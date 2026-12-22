import jwt from 'jsonwebtoken';

const DEFAULT_SECRET = 'qr-share-secret-key-change-in-prod';
export const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
export const ROOM_SWEEP_MS = 5 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAIR_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_PAIRS_PER_SOCKET = 20;
const MAX_PAIR_PEERS = 4;
const MAX_SIGNAL_BYTES = 64 * 1024;

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function safeJsonSize(v) {
  try {
    return JSON.stringify(v).length;
  } catch {
    return Infinity;
  }
}

/**
 * Signaling server.
 *
 * Rooms (owner + guest, max 2):
 *   - owner checks in with a JWT minted by POST /api/rooms/create
 *   - guest joins by unguessable roomId (from the QR link)
 *   - offer/answer/ice-candidate/cancel-transfer are relayed only between the two
 *     verified members of the room — any socket that is not a member is ignored
 *
 * Pair channels (up to 4 devices, opaque pairId derived from a device-local secret):
 *   - presence + signaling only; the server stores nothing about the pairing
 */
export function setupSignaling(io, options = {}) {
  const JWT_SECRET = options.jwtSecret || process.env.JWT_SECRET || DEFAULT_SECRET;
  const inactivityTimeout = options.inactivityTimeout ?? INACTIVITY_TIMEOUT_MS;
  const sweepMs = options.sweepMs ?? ROOM_SWEEP_MS;

  // roomId -> { ownerSocketId, guestSocketId, createdAt, lastActive }
  const rooms = new Map();
  // pairId -> Set<socketId>
  const pairRooms = new Map();
  // socketId -> Set<pairId>
  const socketPairs = new Map();

  function cleanupInactiveRooms() {
    const now = Date.now();
    for (const [roomId, room] of rooms.entries()) {
      if (now - room.lastActive > inactivityTimeout) {
        io.to(roomId).emit('room-expired', {
          message: 'Room expired due to 30 minutes of inactivity'
        });
        rooms.delete(roomId);
      }
    }
  }

  const sweep = setInterval(cleanupInactiveRooms, sweepMs);
  if (typeof sweep.unref === 'function') sweep.unref();

  function removePairSocket(socket, pairId) {
    const peers = pairRooms.get(pairId);
    const set = socketPairs.get(socket.id);
    if (set) set.delete(pairId);
    socket.leave(`pair:${pairId}`);
    if (!peers) return;
    const had = peers.delete(socket.id);
    if (peers.size === 0) pairRooms.delete(pairId);
    if (had) {
      // Remaining devices: online if at least one other device is still connected.
      io.to(`pair:${pairId}`).emit('pair-presence', {
        pairId,
        online: peers.size > 1
      });
    }
  }

  io.on('connection', (socket) => {
    let currentRoomId = null;
    let currentRole = null; // 'owner' | 'guest'

    function leaveCurrentRoom() {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      const roomId = currentRoomId;
      const role = currentRole;
      currentRoomId = null;
      currentRole = null;
      if (!room) return;

      const otherId = room.ownerSocketId === socket.id ? room.guestSocketId : room.ownerSocketId;
      if (role === 'owner') room.ownerSocketId = null;
      else if (role === 'guest') room.guestSocketId = null;

      socket.leave(roomId);
      if (otherId) {
        io.to(otherId).emit('peer-disconnected', { role });
      }
      if (!room.ownerSocketId && !room.guestSocketId) {
        rooms.delete(roomId);
      }
    }

    function memberRoom(roomId) {
      if (typeof roomId !== 'string') return null;
      const room = rooms.get(roomId);
      if (!room) return null;
      if (room.ownerSocketId !== socket.id && room.guestSocketId !== socket.id) return null;
      return room;
    }

    function relayToPeer(roomId, event, payload) {
      const room = memberRoom(roomId);
      if (!room) return;
      room.lastActive = Date.now();
      const target =
        room.ownerSocketId === socket.id ? room.guestSocketId : room.ownerSocketId;
      if (target) io.to(target).emit(event, payload);
    }

    /**
     * Join a room as owner (JWT required) or guest (roomId only).
     */
    socket.on('join-room', (payload = {}) => {
      if (!isPlainObject(payload)) return;
      const { roomId, token, role } = payload;

      if (typeof roomId !== 'string' || !UUID_RE.test(roomId)) {
        return socket.emit('error-msg', { message: 'Invalid room ID' });
      }
      if (role !== 'owner' && role !== 'guest') {
        return socket.emit('error-msg', { message: 'Invalid role specified' });
      }

      if (currentRoomId && currentRoomId !== roomId) {
        leaveCurrentRoom();
      }

      let room = rooms.get(roomId);

      if (role === 'owner') {
        try {
          const decoded = jwt.verify(token, JWT_SECRET);
          if (decoded.roomId !== roomId || decoded.role !== 'sender') {
            return socket.emit('error-msg', { message: 'Invalid room ownership token' });
          }
        } catch {
          return socket.emit('error-msg', { message: 'Invalid or expired room token' });
        }

        if (!room) {
          room = {
            ownerSocketId: socket.id,
            guestSocketId: null,
            createdAt: Date.now(),
            lastActive: Date.now()
          };
          rooms.set(roomId, room);
        } else {
          if (room.ownerSocketId && room.ownerSocketId !== socket.id) {
            const oldOwner = io.sockets.sockets.get(room.ownerSocketId);
            if (oldOwner) {
              oldOwner.leave(roomId);
              oldOwner.emit('error-msg', { message: 'Room ownership moved to another session' });
            }
          }
          room.ownerSocketId = socket.id;
          room.lastActive = Date.now();
        }

        currentRoomId = roomId;
        currentRole = 'owner';
        socket.join(roomId);
        socket.emit('room-joined', { role: 'owner', roomId });
        if (room.guestSocketId && room.guestSocketId !== socket.id) {
          socket.emit('peer-joined', { role: 'guest' });
        }
        return;
      }

      // guest
      if (!room) {
        return socket.emit('error-msg', { message: 'Room does not exist or has expired' });
      }
      if (room.guestSocketId && room.guestSocketId !== socket.id) {
        const oldGuest = io.sockets.sockets.get(room.guestSocketId);
        if (oldGuest && oldGuest.connected) {
          return socket.emit('error-msg', { message: 'Room is full. Maximum 2 peers allowed.' });
        }
      }
      if (room.ownerSocketId === socket.id) {
        return socket.emit('error-msg', { message: 'Cannot join your own room as guest' });
      }

      room.guestSocketId = socket.id;
      room.lastActive = Date.now();
      currentRoomId = roomId;
      currentRole = 'guest';
      socket.join(roomId);
      socket.emit('room-joined', { role: 'guest', roomId });
      if (room.ownerSocketId) {
        io.to(room.ownerSocketId).emit('peer-joined', { role: 'guest' });
        socket.emit('peer-joined', { role: 'owner' });
      }
    });

    socket.on('offer', (payload = {}) => {
      if (!isPlainObject(payload) || !isPlainObject(payload.offer)) return;
      relayToPeer(payload.roomId, 'offer', { offer: payload.offer });
    });

    socket.on('answer', (payload = {}) => {
      if (!isPlainObject(payload) || !isPlainObject(payload.answer)) return;
      relayToPeer(payload.roomId, 'answer', { answer: payload.answer });
    });

    socket.on('ice-candidate', (payload = {}) => {
      if (!isPlainObject(payload) || !isPlainObject(payload.candidate)) return;
      relayToPeer(payload.roomId, 'ice-candidate', { candidate: payload.candidate });
    });

    socket.on('cancel-transfer', (payload = {}) => {
      if (!isPlainObject(payload)) return;
      relayToPeer(payload.roomId, 'transfer-cancelled', { cancelledBy: currentRole });
    });

    socket.on('pair-join', (payload = {}) => {
      if (!isPlainObject(payload)) return;
      const { pairId } = payload;
      if (typeof pairId !== 'string' || !PAIR_ID_RE.test(pairId)) {
        return socket.emit('error-msg', { message: 'Invalid pair ID' });
      }

      let set = socketPairs.get(socket.id);
      if (!set) {
        set = new Set();
        socketPairs.set(socket.id, set);
      }

      if (set.has(pairId)) {
        const peers = pairRooms.get(pairId);
        const online = peers ? [...peers].some((id) => id !== socket.id) : false;
        socket.emit('pair-presence', { pairId, online });
        return;
      }

      if (set.size >= MAX_PAIRS_PER_SOCKET) {
        return socket.emit('error-msg', { message: 'Too many paired devices' });
      }

      let peers = pairRooms.get(pairId);
      if (!peers) {
        peers = new Set();
        pairRooms.set(pairId, peers);
      }
      if (peers.size >= MAX_PAIR_PEERS) {
        set.delete(pairId);
        return socket.emit('error-msg', { message: 'Pair channel is full' });
      }

      const wasOnline = peers.size > 0;
      peers.add(socket.id);
      set.add(pairId);
      socket.join(`pair:${pairId}`);
      socket.emit('pair-presence', { pairId, online: wasOnline });
      if (wasOnline) {
        socket.to(`pair:${pairId}`).emit('pair-presence', { pairId, online: true });
      }
    });

    socket.on('pair-leave', (payload = {}) => {
      if (!isPlainObject(payload)) return;
      if (typeof payload.pairId !== 'string' || !PAIR_ID_RE.test(payload.pairId)) return;
      removePairSocket(socket, payload.pairId);
    });

    socket.on('pair-signal', (payload = {}) => {
      if (!isPlainObject(payload)) return;
      const { pairId, signal } = payload;
      if (typeof pairId !== 'string' || !PAIR_ID_RE.test(pairId)) return;
      const set = socketPairs.get(socket.id);
      if (!set || !set.has(pairId)) return;
      if (!isPlainObject(signal) || safeJsonSize(signal) > MAX_SIGNAL_BYTES) return;
      socket.to(`pair:${pairId}`).emit('pair-signal', { pairId, signal });
    });

    socket.on('disconnect', () => {
      leaveCurrentRoom();
      const set = socketPairs.get(socket.id);
      if (set) {
        for (const pairId of [...set]) removePairSocket(socket, pairId);
        socketPairs.delete(socket.id);
      }
    });
  });

  return {
    rooms,
    pairRooms,
    stop: () => clearInterval(sweep)
  };
}
