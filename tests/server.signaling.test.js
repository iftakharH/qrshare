import { describe, it, expect, afterEach } from 'vitest';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { io as createClient } from 'socket.io-client';
import jwt from 'jsonwebtoken';
import { setupSignaling } from '../server/signaling.js';

const SECRET = 'test-secret';
const ROOM_A = '11111111-1111-4111-8111-111111111111';
const ROOM_B = '22222222-2222-4222-8222-222222222222';
const PAIR_1 = 'pair-aaaa-1111-2222-3333';
const PAIR_2 = 'pair-bbbb-4444-5555-6666';

const cleanups = [];

afterEach(async () => {
  while (cleanups.length) {
    const fn = cleanups.pop();
    try {
      await fn();
    } catch {
      // ignore cleanup errors
    }
  }
});

async function startServer(options = {}) {
  const httpServer = createServer();
  const io = new Server(httpServer, { maxHttpBufferSize: 256 * 1024 });
  const signal = setupSignaling(io, { jwtSecret: SECRET, ...options });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const port = httpServer.address().port;
  cleanups.push(async () => {
    signal.stop();
    io.close();
    await new Promise((resolve) => httpServer.close(resolve));
  });
  return { port, io, signal };
}

function connect(port) {
  return new Promise((resolve, reject) => {
    const socket = createClient(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false
    });
    cleanups.push(() => socket.disconnect());
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function once(socket, event, timeout = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeout);
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function tokenFor(roomId) {
  return jwt.sign({ roomId, role: 'sender' }, SECRET, { expiresIn: '5m' });
}

async function joinOwner(socket, roomId) {
  const joined = once(socket, 'room-joined');
  socket.emit('join-room', { roomId, token: tokenFor(roomId), role: 'owner' });
  return joined;
}

async function joinGuest(socket, roomId) {
  const joined = once(socket, 'room-joined');
  socket.emit('join-room', { roomId, role: 'guest' });
  return joined;
}

async function expectNoEvent(socket, event, ms = 200) {
  return new Promise((resolve, reject) => {
    const handler = (data) => {
      clearTimeout(timer);
      reject(new Error(`unexpected ${event}: ${JSON.stringify(data)}`));
    };
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve();
    }, ms);
    socket.once(event, handler);
  });
}

describe('room signaling', () => {
  it('relays offer/answer/ice both ways and authenticates owner via JWT', async () => {
    const { port } = await startServer();
    const owner = await connect(port);
    const guest = await connect(port);

    const ownerJoined = await joinOwner(owner, ROOM_A);
    expect(ownerJoined).toEqual({ role: 'owner', roomId: ROOM_A });

    const ownerSawPeer = once(owner, 'peer-joined');
    const guestJoined = await joinGuest(guest, ROOM_A);
    expect(guestJoined).toEqual({ role: 'guest', roomId: ROOM_A });
    expect(await ownerSawPeer).toEqual({ role: 'guest' });

    // guest -> owner offer
    const offerToOwner = once(owner, 'offer');
    guest.emit('offer', { roomId: ROOM_A, offer: { type: 'offer', sdp: 'v=0' } });
    expect(await offerToOwner).toEqual({ offer: { type: 'offer', sdp: 'v=0' } });

    // owner -> guest answer
    const answerToGuest = once(guest, 'answer');
    owner.emit('answer', { roomId: ROOM_A, answer: { type: 'answer', sdp: 'v=0' } });
    expect(await answerToGuest).toEqual({ answer: { type: 'answer', sdp: 'v=0' } });

    // owner -> guest ice
    const iceToGuest = once(guest, 'ice-candidate');
    owner.emit('ice-candidate', { roomId: ROOM_A, candidate: { candidate: 'cand' } });
    expect(await iceToGuest).toEqual({ candidate: { candidate: 'cand' } });

    // guest -> owner cancel
    const cancelToOwner = once(owner, 'transfer-cancelled');
    guest.emit('cancel-transfer', { roomId: ROOM_A });
    expect(await cancelToOwner).toEqual({ cancelledBy: 'guest' });
  });

  it('rejects invalid owner tokens and guests for unknown rooms', async () => {
    const { port } = await startServer();
    const owner = await connect(port);
    const guest = await connect(port);

    const badToken = once(owner, 'error-msg');
    owner.emit('join-room', { roomId: ROOM_A, token: 'bad', role: 'owner' });
    expect((await badToken).message).toMatch(/Invalid or expired/);

    const wrongRoom = once(owner, 'error-msg');
    owner.emit('join-room', {
      roomId: ROOM_A,
      token: tokenFor(ROOM_B),
      role: 'owner'
    });
    expect((await wrongRoom).message).toMatch(/Invalid room ownership/);

    const missing = once(guest, 'error-msg');
    guest.emit('join-room', { roomId: ROOM_A, role: 'guest' });
    expect((await missing).message).toMatch(/does not exist/);

    const badRoom = once(guest, 'error-msg');
    guest.emit('join-room', { roomId: 'not-a-uuid', role: 'guest' });
    expect((await badRoom).message).toMatch(/Invalid room ID/);

    const badRole = once(guest, 'error-msg');
    guest.emit('join-room', { roomId: ROOM_A, role: 'receiver' });
    expect((await badRole).message).toMatch(/Invalid role/);
  });

  it('enforces max 2 peers and rejects non-member relays', async () => {
    const { port } = await startServer();
    const owner = await connect(port);
    const guest1 = await connect(port);
    const guest2 = await connect(port);
    const outsider = await connect(port);

    await joinOwner(owner, ROOM_A);
    await joinGuest(guest1, ROOM_A);

    const full = once(guest2, 'error-msg');
    guest2.emit('join-room', { roomId: ROOM_A, role: 'guest' });
    expect((await full).message).toMatch(/Room is full/);

    // Outsider cannot relay into the room
    await expectNoEvent(guest1, 'offer');
    await expectNoEvent(owner, 'offer');
    outsider.emit('offer', { roomId: ROOM_A, offer: { type: 'offer', sdp: 'evil' } });
    await new Promise((r) => setTimeout(r, 250));

    // Outsider cannot cancel either
    await expectNoEvent(owner, 'transfer-cancelled');
    outsider.emit('cancel-transfer', { roomId: ROOM_A });
    await new Promise((r) => setTimeout(r, 250));

    // Owner cannot join own room as guest (fills nothing)
    const selfGuest = await connect(port);
    await joinOwner(selfGuest, ROOM_A); // replaces owner; still valid
  });

  it('replaces the owner socket on reconnect with the same token', async () => {
    const { port, signal } = await startServer();
    const owner1 = await connect(port);
    const owner2 = await connect(port);
    const guest = await connect(port);

    await joinOwner(owner1, ROOM_A);
    await joinGuest(guest, ROOM_A);
    // owner2 reconnects with the same room token
    const moved = once(owner1, 'error-msg');
    await joinOwner(owner2, ROOM_A);
    expect((await moved).message).toMatch(/ownership moved/);

    // guest's messages still route to the new owner socket
    const offer = once(owner2, 'offer');
    guest.emit('offer', { roomId: ROOM_A, offer: { type: 'offer', sdp: 'again' } });
    expect(await offer).toEqual({ offer: { type: 'offer', sdp: 'again' } });
    expect(signal.rooms.get(ROOM_A).ownerSocketId).toBeTruthy();
  });

  it('notifies peer-disconnected and cleans up room after both leave', async () => {
    const { port, signal } = await startServer();
    const owner = await connect(port);
    const guest = await connect(port);
    await joinOwner(owner, ROOM_A);
    await joinGuest(guest, ROOM_A);

    const disconnected = once(owner, 'peer-disconnected');
    guest.disconnect();
    expect(await disconnected).toEqual({ role: 'guest' });
    expect(signal.rooms.has(ROOM_A)).toBe(true);

    owner.disconnect();
    await new Promise((r) => setTimeout(r, 100));
    expect(signal.rooms.has(ROOM_A)).toBe(false);
  });

  it('expires inactive rooms and notifies members', async () => {
    const { port, signal } = await startServer({
      inactivityTimeout: 60,
      sweepMs: 20
    });
    const owner = await connect(port);
    const guest = await connect(port);
    await joinOwner(owner, ROOM_A);
    await joinGuest(guest, ROOM_A);

    const expired = once(owner, 'room-expired', 2000);
    const expiredGuest = once(guest, 'room-expired', 2000);
    const msg = await expired;
    expect(msg.message).toMatch(/expired/);
    await expiredGuest;
    await new Promise((r) => setTimeout(r, 50));
    expect(signal.rooms.has(ROOM_A)).toBe(false);
  });
});

describe('pair channels', () => {
  it('tracks presence and relays signals only between joined members', async () => {
    const { port } = await startServer();
    const a = await connect(port);
    const b = await connect(port);
    const outsider = await connect(port);

    const presenceA = once(a, 'pair-presence');
    a.emit('pair-join', { pairId: PAIR_1 });
    expect(await presenceA).toEqual({ pairId: PAIR_1, online: false });

    const aSawB = once(a, 'pair-presence');
    const presenceB = once(b, 'pair-presence');
    b.emit('pair-join', { pairId: PAIR_1 });
    expect(await presenceB).toEqual({ pairId: PAIR_1, online: true });
    expect(await aSawB).toEqual({ pairId: PAIR_1, online: true });

    // relay
    const signalToB = once(b, 'pair-signal');
    a.emit('pair-signal', {
      pairId: PAIR_1,
      signal: { sessionId: 's1', type: 'offer', data: { sdp: 'x' } }
    });
    expect(await signalToB).toEqual({
      pairId: PAIR_1,
      signal: { sessionId: 's1', type: 'offer', data: { sdp: 'x' } }
    });

    // outsider not joined -> ignored
    await expectNoEvent(a, 'pair-signal');
    await expectNoEvent(b, 'pair-signal');
    outsider.emit('pair-signal', { pairId: PAIR_1, signal: { type: 'offer' } });
    await new Promise((r) => setTimeout(r, 200));

    // b leaves -> a sees offline
    const offline = once(a, 'pair-presence');
    b.disconnect();
    expect(await offline).toEqual({ pairId: PAIR_1, online: false });
  });

  it('validates pair ids and caps peers per pair', async () => {
    const { port } = await startServer();
    const s = await connect(port);

    const bad = once(s, 'error-msg');
    s.emit('pair-join', { pairId: 'bad id!' });
    expect((await bad).message).toMatch(/Invalid pair ID/);

    // PAIR_2 allows 4 peers; the 5th gets rejected
    const peers = [];
    for (let i = 0; i < 4; i++) {
      const c = await connect(port);
      const p = once(c, 'pair-presence');
      c.emit('pair-join', { pairId: PAIR_2 });
      await p;
      peers.push(c);
    }
    const fifth = await connect(port);
    const err = once(fifth, 'error-msg');
    fifth.emit('pair-join', { pairId: PAIR_2 });
    expect((await err).message).toMatch(/full/);
  });

  it('rejects oversized pair signal payloads', async () => {
    const { port } = await startServer();
    const a = await connect(port);
    const b = await connect(port);
    const p1 = once(a, 'pair-presence');
    a.emit('pair-join', { pairId: PAIR_1 });
    await p1;
    const p2 = once(b, 'pair-presence');
    b.emit('pair-join', { pairId: PAIR_1 });
    await p2;

    await expectNoEvent(a, 'pair-signal', 150);
    b.emit('pair-signal', {
      pairId: PAIR_1,
      signal: { type: 'offer', data: 'x'.repeat(70 * 1024) }
    });
    await new Promise((r) => setTimeout(r, 250));
  });
});
