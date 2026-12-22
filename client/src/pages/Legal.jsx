import React, { useEffect } from 'react';
import { ArrowLeft, ExternalLink, LifeBuoy, ShieldCheck, Scale } from 'lucide-react';

const UPDATED = '23 December 2026';

const TERMS = {
  eyebrow: 'Legal · Terms',
  title: 'Terms of Service',
  intro:
    'These Terms of Service ("Terms") govern your use of QRShare (the "Service"), a free, browser-based tool for transferring files and text directly between devices. By using the Service, you agree to these Terms. If you do not agree, please do not use the Service.',
  sections: [
    {
      id: 'the-service',
      heading: '1. The Service',
      paragraphs: [
        'QRShare lets two devices connect through a QR code or link and send files, links and short messages directly between their browsers. It is free to use and does not require an account.',
        'We do not provide cloud storage. Files and messages are not uploaded to or stored on our servers. We may change, limit, suspend or discontinue any part of the Service (including limits and availability) at any time.'
      ]
    },
    {
      id: 'eligibility',
      heading: '2. Eligibility and acceptable use',
      paragraphs: [
        'You must be at least 13 years old (or the minimum age of digital consent in your country) and able to form a binding contract to use the Service.',
        'You agree to use the Service lawfully and not to:'
      ],
      bullets: [
        'Send or share illegal content, including child sexual abuse material, malware or content that infringes someone else’s rights.',
        'Harass, threaten, defraud or intentionally harm another person.',
        'Share files or text you do not have the right to share.',
        'Probe, overload, disrupt or attempt to bypass security, rate limits or access controls, or create rooms through automated means at excessive volume.',
        'Use the Service to send spam or in violation of applicable export control or sanctions laws.'
      ]
    },
    {
      id: 'your-content',
      heading: '3. Your content and responsibility',
      paragraphs: [
        'You keep all rights to the files and messages you send. Because transfers travel directly between devices, we never receive or store your content.',
        'You are responsible for what you send and for who receives your connection link or QR code. Anyone with an active room link can join that room while it is open, so only share it with people you trust. Always compare the 6-digit verification code shown on both devices before sending sensitive files.'
      ]
    },
    {
      id: 'direct-connections',
      heading: '4. Direct connections and service limits',
      paragraphs: [
        'Transfers use a direct, encrypted connection between the two browsers. Some networks — particularly certain mobile carriers — block direct connections. In that case a transfer may fail, and the Service will suggest putting both devices on the same Wi-Fi network.',
        'Current limits include up to 2 GB per file, 100 files per batch, 64 KB per text message, and rooms that expire after 30 minutes of inactivity. These limits may change.'
      ]
    },
    {
      id: 'no-warranty',
      heading: '5. Availability and no warranty',
      paragraphs: [
        'The Service is provided "as is" and "as available", without warranties of any kind, whether express or implied — including merchantability, fitness for a particular purpose, non-infringement, or uninterrupted, error-free or secure operation.',
        'We do not guarantee that any transfer will succeed or that the Service will be available at any given time. You use the Service at your own risk. Always keep your own copy of important files.'
      ]
    },
    {
      id: 'liability',
      heading: '6. Limitation of liability',
      paragraphs: [
        'To the maximum extent permitted by law, QRShare and its operator will not be liable for any indirect, incidental, special, consequential, exemplary or punitive damages, or for any loss of data, files, profits, goodwill or business interruption, arising out of or in connection with the Service.',
        'To the maximum extent permitted by law, the total liability of QRShare and its operator for all claims relating to the Service will not exceed the amount you paid us to use the Service in the 12 months before the claim (which is $0, because the Service is free). Some jurisdictions do not allow certain limitations, so parts of this section may not apply to you.'
      ]
    },
    {
      id: 'indemnity',
      heading: '7. Indemnity',
      paragraphs: [
        'You agree to indemnify and hold harmless the operator of QRShare from claims, damages, liabilities and reasonable expenses (including legal fees) arising from your use of the Service, content you send, or your breach of these Terms or the rights of others.'
      ]
    },
    {
      id: 'third-parties',
      heading: '8. Third-party services',
      paragraphs: [
        'The Service runs on third-party hosting and infrastructure providers, and may link to external sites such as the project’s public code repository. We are not responsible for third-party services, and their own terms and privacy policies apply to your use of them.'
      ]
    },
    {
      id: 'changes',
      heading: '9. Changes to these Terms',
      paragraphs: [
        'We may update these Terms from time to time. The updated version will be posted on this page with a new "Last updated" date. By continuing to use the Service after an update, you accept the revised Terms.'
      ]
    },
    {
      id: 'termination',
      heading: '10. Termination',
      paragraphs: [
        'You may stop using the Service at any time. We may rate-limit, suspend or discontinue access or features where reasonably necessary to protect the Service or others, or in response to a violation of these Terms. Sections on liability, indemnity and governing law survive termination.'
      ]
    },
    {
      id: 'governing-law',
      heading: '11. Governing law',
      paragraphs: [
        'These Terms are governed by the laws applicable at the operator’s principal place of business, without regard to conflict-of-law principles, and any dispute will be subject to the exclusive jurisdiction of the courts located there. Nothing in these Terms limits mandatory consumer rights available to you where you live.'
      ]
    },
    {
      id: 'contact',
      heading: '12. Contact',
      paragraphs: [
        'Questions about these Terms can be raised through the Contact page.'
      ]
    }
  ]
};

const PRIVACY = {
  eyebrow: 'Legal · Privacy',
  title: 'Privacy Policy',
  intro:
    'This Privacy Policy explains what information QRShare processes when you use the Service, why, and the choices you have. In short: there are no accounts, no uploads, no analytics and no tracking. Files and messages travel directly between the two devices.',
  sections: [
    {
      id: 'summary',
      heading: '1. The short version',
      bullets: [
        'We do not receive, store or inspect your files or messages.',
        'There are no accounts, no advertising, no analytics and no third-party tracking scripts.',
        'The server processes only the small amount of technical data needed to introduce two devices to each other, in memory, for as long as a room exists.',
        'Saved devices, transfer history and app settings are stored only in your browser on your device.',
        'You can delete local data at any time by clearing this site’s data in your browser.'
      ]
    },
    {
      id: 'what-we-dont-collect',
      heading: '2. Information we do not collect',
      paragraphs: [
        'We do not collect your file contents, file names or sizes, message content, contacts, precise location, payment details, or any account or profile information (we do not offer accounts).',
        'File names, types and sizes are sent only to the other device over the encrypted connection, and are stored in transfer history on the participating devices only. They are not sent to our server.'
      ]
    },
    {
      id: 'server-data',
      heading: '3. Information processed by the server',
      paragraphs: [
        'To connect two devices, the server temporarily processes:'
      ],
      bullets: [
        'Room identifiers, a signed room token and connection-signaling messages (such as session descriptions and network candidates). These live in server memory only, and rooms are deleted when both devices leave or after 30 minutes of inactivity.',
        'An opaque device-pair identifier (a SHA-256 hash derived from a secret generated on your device) used for online presence and connection setup between saved devices. The underlying secret never leaves your devices.',
        'Your IP address is used transiently to enforce rate limits (for example, limiting room creation per IP) and protect the Service from abuse. The application does not store it in a database.',
        'Standard technical logs (such as IP address, request time and user agent) may be recorded by our hosting provider as part of operating its infrastructure, under its own privacy terms.',
        'If the operator enables a relay service (TURN) for networks that block direct connections, short-lived relay credentials are issued to your browser. When a relay is used, encrypted traffic passes through that provider, which can see your IP address and connection metadata — not the content of your files.'
      ]
    },
    {
      id: 'local-storage',
      heading: '4. Data stored on your device',
      paragraphs: [
        'QRShare stores a small amount of information in your browser so it works the way you expect. This data never leaves your device unless you send a file containing it. It is described in detail in the Cookie & Storage Policy.'
      ],
      bullets: [
        'Saved devices: the device label, a secret used to authenticate the paired device, its opaque identifier and the date it was saved.',
        'Transfer history: file names, sizes, direction (sent or received), peer label and timestamp.',
        'App settings: your device label.',
        'Temporary share-menu files: files or text you choose to share into QRShare through the system share menu, removed after the app picks them up.',
        'Offline app cache: static app files stored by the service worker so QRShare can open offline.'
      ]
    },
    {
      id: 'how-we-use',
      heading: '5. How and why we use information',
      paragraphs: [
        'We process the limited technical data described above only to operate the Service, connect devices, prevent abuse and keep the Service secure. We do not use it for advertising or profiling and we do not sell it.',
        'Where data-protection laws such as the GDPR apply, our legal bases are our legitimate interest in operating and protecting a free, anonymous service, and your consent where required (for example, camera access when you choose to scan a QR code).'
      ]
    },
    {
      id: 'camera',
      heading: '6. Camera access',
      paragraphs: [
        'QR scanning asks for camera permission only when you open the scanner. Video frames are processed locally in your browser to find a QR code and are never uploaded or stored. If you prefer not to use the camera, you can upload a QR image instead.'
      ]
    },
    {
      id: 'sharing',
      heading: '7. When information is shared',
      paragraphs: [
        'We do not sell or rent personal information. Limited technical data is processed by our hosting and infrastructure providers on our behalf to run the Service. The other device receives the files, messages and file details you choose to send it.',
        'We may disclose information if required by law or if reasonably necessary to protect the rights, safety or security of users, the public or the Service. Because we keep no identifying database, the only data potentially available is transient technical data held by infrastructure providers.'
      ]
    },
    {
      id: 'retention',
      heading: '8. Retention and deletion',
      paragraphs: [
        'Server memory is cleared automatically: rooms and presence data exist only while a connection is active and expire after at most 30 minutes of inactivity or on server restart.',
        'Local data remains in your browser until you delete it. You can remove individual saved devices, clear transfer history in the app, or clear this site’s data in your browser settings, which removes saved devices, history and the offline cache.'
      ]
    },
    {
      id: 'your-rights',
      heading: '9. Your rights',
      paragraphs: [
        'Depending on where you live, you may have rights to access, correct, delete, restrict or object to processing of your personal data, to data portability, and to lodge a complaint with your local data-protection authority. We do not sell personal information or use it for cross-context behavioral advertising.',
        'Because the Service has no accounts or database and we cannot identify you, we generally cannot locate data about you to export or erase. You can exercise effective control over local data at any time by clearing it in your browser. You can contact us with any privacy question.'
      ]
    },
    {
      id: 'security',
      heading: '10. Security',
      paragraphs: [
        'Traffic between your browser and the server is encrypted with HTTPS, and file data is transferred over an end-to-end encrypted connection between the two browsers. The 6-digit verification code helps you confirm that you are connected to the right device.',
        'No method of transmission or storage is completely secure. Use a current browser and avoid sending highly sensitive files to recipients you do not trust.'
      ]
    },
    {
      id: 'international',
      heading: '11. International processing',
      paragraphs: [
        'The hosting and infrastructure providers that operate the Service may process technical data in countries other than yours. Where required by law, those providers use appropriate safeguards for international transfers.'
      ]
    },
    {
      id: 'children',
      heading: '12. Children’s privacy',
      paragraphs: [
        'The Service is not directed to children under 13 (or the minimum age of digital consent in your country). We do not knowingly collect personal information from children. If you believe a child has used the Service in violation of these Terms, please contact us.'
      ]
    },
    {
      id: 'changes',
      heading: '13. Changes to this policy',
      paragraphs: [
        'We may update this Privacy Policy from time to time. The revised version will be posted here with a new "Last updated" date. If we make material changes, we will highlight them on this page.'
      ]
    },
    {
      id: 'contact',
      heading: '14. Contact',
      paragraphs: [
        'For privacy questions or requests, please use the Contact page.'
      ]
    }
  ]
};

const COOKIES = {
  eyebrow: 'Legal · Cookies & Storage',
  title: 'Cookie & Storage Policy',
  intro:
    'This policy explains how QRShare uses cookies and browser storage. The short version: QRShare does not use tracking cookies, ads or analytics. It stores a small amount of data locally in your browser so saved devices, history and the offline app work.',
  sections: [
    {
      id: 'cookies',
      heading: '1. Cookies',
      paragraphs: [
        'QRShare does not set cookies for analytics, advertising or tracking, and we do not embed third-party tracking scripts, pixels or social plugins. The application itself does not set any cookies.',
        'Our hosting provider may process standard technical request data (such as IP address and user agent) in its server logs as described in the Privacy Policy.'
      ]
    },
    {
      id: 'local-storage',
      heading: '2. Local browser storage we use',
      paragraphs: ['All of the following is stored on your device and is under your control:'],
      bullets: [
        'qrshare database (IndexedDB) — saved devices (device label, pairing secret, opaque pair identifier, saved date), transfer history (file names, sizes, direction, peer label, timestamp — never file contents) and your device label setting.',
        'qrshare-inbox database (IndexedDB) — files or text you share into QRShare from the operating system share menu. Entries are removed as soon as the app picks them up, with a periodic clean-up for abandoned entries.',
        'Cache Storage (qrshare-*) — static app files saved by the service worker so QRShare can open and work offline. Old caches are removed when the app updates.',
        'Service worker — a local background script that provides the offline app shell and handles the share target. It does not send your data anywhere.'
      ]
    },
    {
      id: 'third-parties',
      heading: '3. Third-party storage',
      paragraphs: [
        'QRShare loads no third-party analytics, advertising or social scripts and sets no third-party cookies. Fonts and app assets are served by the same site.'
      ]
    },
    {
      id: 'managing',
      heading: '4. Managing and deleting storage',
      bullets: [
        'Remove individual saved devices in My Devices, or clear transfer history under Recent transfers.',
        'Clear this site’s stored data in your browser settings to delete saved devices, history, temporary share files and the offline cache.',
        'In private/incognito windows, local storage and caches are cleared when you close the window.',
        'Removing the installed app or clearing site data removes the service worker and its cache.'
      ]
    },
    {
      id: 'changes',
      heading: '5. Changes and contact',
      paragraphs: [
        'We may update this policy from time to time; the "Last updated" date above will change. For questions, use the Contact page.'
      ]
    }
  ]
};

const PAGES = { terms: TERMS, privacy: PRIVACY, cookies: COOKIES };

function SectionBody({ section }) {
  return (
    <section id={section.id} className="scroll-mt-24">
      <h2 className="font-display text-2xl leading-tight">{section.heading}</h2>
      <div className="mt-3 space-y-3 text-sm text-ink-soft leading-relaxed">
        {section.paragraphs &&
          section.paragraphs.map((text, index) => <p key={index}>{text}</p>)}
        {section.bullets && (
          <ul className="space-y-2 pt-1">
            {section.bullets.map((item, index) => (
              <li key={index} className="flex items-start gap-2.5">
                <span className="mt-2 inline-block w-1.5 h-1.5 rounded-[1px] bg-accent flex-shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function LegalLinks() {
  return (
    <div className="border-t border-ink/10 pt-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      <span>Also see:</span>
      <a className="text-accent hover:text-accent-deep font-semibold" href="/terms">Terms of Service</a>
      <span>·</span>
      <a className="text-accent hover:text-accent-deep font-semibold" href="/privacy">Privacy Policy</a>
      <span>·</span>
      <a className="text-accent hover:text-accent-deep font-semibold" href="/cookies">Cookie &amp; Storage Policy</a>
      <span>·</span>
      <a className="text-accent hover:text-accent-deep font-semibold" href="/contact">Contact</a>
    </div>
  );
}

function ContactPage() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const cards = [
    {
      icon: LifeBuoy,
      title: 'Questions, bugs & feedback',
      body: 'Open an issue on the project repository. Please include your browser and a short description of what happened — never include personal files.',
      href: 'https://github.com/iftakharH/qrshare/issues',
      label: 'github.com/iftakharH/qrshare/issues'
    },
    {
      icon: ShieldCheck,
      title: 'Security reports',
      body: 'If you believe you found a security vulnerability, please report it privately through GitHub’s security advisory form instead of opening a public issue with exploit details.',
      href: 'https://github.com/iftakharH/qrshare/security/advisories/new',
      label: 'Report a vulnerability privately'
    },
    {
      icon: Scale,
      title: 'Privacy & legal requests',
      body: 'Read our Terms, Privacy Policy and Cookie & Storage Policy for how the Service works and what data is processed. For other legal questions, open an issue on the repository.',
      href: '/privacy',
      label: 'Read the Privacy Policy'
    }
  ];

  return (
    <div className="max-w-3xl mx-auto">
      <div className="mb-6">
        <a
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink font-medium"
        >
          <ArrowLeft className="w-4 h-4" /> Back to home
        </a>
      </div>
      <header className="border-b border-ink/15 pb-6">
        <p className="eyebrow">Contact · QRShare</p>
        <h1 className="mt-2 font-display text-4xl sm:text-5xl leading-tight">Contact &amp; support</h1>
        <p className="mt-4 text-sm text-ink-soft leading-relaxed max-w-2xl">
          QRShare is a free, lightweight project. Questions, bug reports and security disclosures
          are handled through the public repository on a best-effort basis.
        </p>
      </header>

      <div className="mt-8 grid gap-4">
        {cards.map(({ icon: Icon, title, body, href, label }) => (
          <div
            key={title}
            className="surface-card p-5 flex flex-col sm:flex-row sm:items-start gap-4"
          >
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-paper border border-ink/20 text-accent flex-shrink-0">
              <Icon className="w-5 h-5" />
            </span>
            <div className="min-w-0 space-y-1.5">
              <h2 className="text-base font-bold text-ink">{title}</h2>
              <p className="text-sm text-ink-soft leading-relaxed">{body}</p>
              {href.startsWith('http') ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-accent-deep break-all"
                >
                  {label} <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
                </a>
              ) : (
                <a
                  href={href}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-accent-deep"
                >
                  {label}
                </a>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-8">
        <LegalLinks />
      </div>
    </div>
  );
}

/**
 * Legal pages: Terms of Service, Privacy Policy, Cookie & Storage Policy, Contact.
 * Shared route renderer for /terms, /privacy, /cookies, /contact.
 */
export function LegalPage({ type }) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [type]);

  if (type === 'contact') return <ContactPage />;

  const page = PAGES[type];
  if (!page) return null;

  return (
    <div className="max-w-5xl mx-auto">
      <div className="mb-6">
        <a
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink font-medium"
        >
          <ArrowLeft className="w-4 h-4" /> Back to home
        </a>
      </div>

      <header className="border-b border-ink/15 pb-6">
        <p className="eyebrow">{page.eyebrow}</p>
        <h1 className="mt-2 font-display text-4xl sm:text-5xl leading-tight">{page.title}</h1>
        <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
          Last updated · {UPDATED}
        </p>
        <p className="mt-4 text-sm text-ink-soft leading-relaxed max-w-3xl">{page.intro}</p>
      </header>

      <div className="mt-8 grid lg:grid-cols-[220px_minmax(0,1fr)] gap-10 items-start">
        <aside className="hidden lg:block sticky top-24">
          <p className="eyebrow mb-3">On this page</p>
          <ul className="space-y-2 border-l border-ink/15 pl-3">
            {page.sections.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="block text-xs leading-snug text-ink-soft hover:text-accent transition-colors"
                >
                  {section.heading}
                </a>
              </li>
            ))}
          </ul>
        </aside>

        <article className="min-w-0 space-y-8">
          {page.sections.map((section) => (
            <SectionBody key={section.id} section={section} />
          ))}
          <LegalLinks />
        </article>
      </div>
    </div>
  );
}
