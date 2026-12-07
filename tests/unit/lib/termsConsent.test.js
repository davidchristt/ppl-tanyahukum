// ─────────────────────────────────────────────────────────────────────────────
// Unit Tests: lib/client/termsConsent.js (persetujuan S&K + Kebijakan Privasi akun baru)
// ─────────────────────────────────────────────────────────────────────────────

describe('lib/client/termsConsent', () => {
  let t;
  let store;

  beforeEach(async () => {
    jest.resetModules();
    store = {};
    global.localStorage = {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
    };
    global.window = { dispatchEvent: jest.fn() };
    global.Event = class { constructor(type) { this.type = type; } };
    t = await import('@/lib/client/termsConsent');
  });

  afterEach(() => {
    delete global.localStorage;
    delete global.window;
    delete global.Event;
  });

  test('TC-TERMS-01: hanya akun yang dibuat sejak fitur berlaku yang wajib menyetujui', () => {
    const since = Date.parse('2026-11-29T00:00:00+07:00');
    expect(t.requiresConsent('2026-11-29T00:00:00+07:00', since)).toBe(true);
    expect(t.requiresConsent('2026-12-05T10:00:00.000Z', since)).toBe(true);
    expect(t.requiresConsent('2026-11-28T16:59:59.000Z', since)).toBe(false); // 28 Nov 23.59 WIB
    expect(t.requiresConsent(undefined, since)).toBe(false);
    expect(t.requiresConsent('bukan-tanggal', since)).toBe(false);
  });

  test('TC-TERMS-02: persetujuan disimpan per akun beserta versi dokumen, dan memberi tahu halaman', () => {
    expect(t.storedTermsStatus('user-a')).toBeNull();
    t.saveTermsStatus('user-a', 'accepted');
    expect(t.storedTermsStatus('user-a')).toBe('accepted');
    expect(t.storedTermsStatus('user-b')).toBeNull();
    expect(JSON.parse(store['tanyahukum_terms_user-a'])).toMatchObject({ status: 'accepted', version: t.TERMS_VERSION });
    expect(global.window.dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: t.TERMS_EVENT }));
  });

  test('TC-TERMS-03: penyimpanan browser rusak/diblokir → dianggap belum menyetujui (tanpa error)', () => {
    store['tanyahukum_terms_user-a'] = '{rusak';
    expect(t.storedTermsStatus('user-a')).toBeNull();
    global.localStorage.getItem = () => { throw new Error('blocked'); };
    expect(t.storedTermsStatus('user-a')).toBeNull();
  });
});
