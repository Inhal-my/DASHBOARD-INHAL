import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { compile } from '@vue/compiler-dom';

async function loadText(path) {
  const res = await env.ASSETS.fetch(new Request('https://example.com/' + path));
  return res.text();
}

function installDocumentStub() {
  if (globalThis.document) return;
  globalThis.document = {
    createElement: () => {
      const el = {
        _html: '',
        set innerHTML(v) { this._html = String(v); },
        get innerHTML() { return this._html; },
        get textContent() { return this._html; },
        get children() {
          const match = this._html.match(/^<div foo="([\s\S]*)">$/);
          const value = match ? match[1] : this._html;
          return [{ getAttribute: () => value }];
        }
      };
      return el;
    }
  };
}

function extractTemplate(code) {
  const start = code.indexOf('var TEMPLATE =');
  if (start === -1) throw new Error('TEMPLATE not found');
  const end = code.indexOf('function todayLabel', start);
  const block = code.slice(start, end);
  const lines = block.split('\n').slice(1);
  const parts = [];
  for (const raw of lines) {
    let s = raw.trim();
    if (!s) continue;
    if (s.endsWith('+')) s = s.slice(0, -1).trim();
    if (s.endsWith(';')) s = s.slice(0, -1).trim();
    if (s.startsWith("'") && s.endsWith("'")) s = s.slice(1, -1);
    s = s.replace(/\\'/g, "'");
    parts.push(s);
  }
  return parts.join('\n');
}

describe('payment-inspector shared component', () => {
  it('mengekspor komponen dengan template Vue yang valid', async () => {
    const code = await loadText('payment-inspector.js');
    expect(code).toContain("name: 'payment-inspector'");
    const template = extractTemplate(code);
    expect(template.length).toBeGreaterThan(1000);
    installDocumentStub();
    const errors = [];
    compile(template, {
      onError: (e) => errors.push(e.message),
      onWarn: (w) => errors.push('warn: ' + w.message)
    });
    expect(errors).toEqual([]);
  });

  it('menerima props dan memancarkan event yang dipakai kedua halaman', async () => {
    const code = await loadText('payment-inspector.js');
    expect(code).toContain('item: { type: Object, default: null }');
    expect(code).toContain('rpc: { type: Function, required: true }');
    expect(code).toContain('notify: { type: Function, default: function () {} }');
    expect(code).toContain('fetchItem: { type: Function, default: null }');
    expect(code).toContain("emits: ['close', 'saved', 'bukti-enter', 'bukti-leave', 'bukti-close']");
  });

  it('memuat paritas penuh: valid, gratis, empat pilihan, koreksi, timeline, riwayat', async () => {
    const code = await loadText('payment-inspector.js');
    const t = extractTemplate(code);
    expect(t).toContain('class="pi-scrim"');
    expect(t).toContain('class="pm2-panel" :class="{ impact: stamp }"');
    expect(t).toContain('mode === \'view\' && it.statusPembayaran === \'valid\'');
    expect(t).toContain('mode === \'view\' && it.statusPembayaran === \'gratis\'');
    expect(t).toContain("@click=\"pilihKesesuaian('pas')\"");
    expect(t).toContain("@click=\"pilihKesesuaian('kurang')\"");
    expect(t).toContain("@click=\"pilihKesesuaian('lebih')\"");
    expect(t).toContain("@click=\"pilihKesesuaian('gratis')\"");
    expect(t).toContain('@click="openKoreksi"');
    expect(t).toContain('@click="submitKoreksi"');
    expect(t).toContain('Alur Berkas');
    expect(t).toContain('Riwayat Verifikasi & Koreksi');
  });

  it('mempertahankan stempel Valid dan tetap terbuka setelah validasi', async () => {
    const code = await loadText('payment-inspector.js');
    const t = extractTemplate(code);
    expect(t).toContain('v-if="stamp" class="pm-stamp-layer"');
    expect(t).toContain('Terverifikasi oleh Admin');
    expect(t).toContain('{{ todayLabel }}');
    expect(code).toContain('setTimeout(resolve, 1150)');
    expect(code).toContain('this.prefersReducedMotion()');
  });

  it('memakai tiga aksi tulis yang sama dengan expectedRevision', async () => {
    const code = await loadText('payment-inspector.js');
    expect(code).toContain("this.rpc('verifyPembayaran'");
    expect(code).toContain("this.rpc('gratiskanPembayaran'");
    expect(code).toContain("this.rpc('correctPembayaran'");
    expect(code).toContain('expectedRevision: it.revision');
    expect(code).toContain("this.$emit('saved'");
    expect(code).toContain("this.$emit('close')");
    expect(code).toContain('fetchItem(it.id)');
  });

  it('menyertakan CSS modal dan animasi stempel', async () => {
    const css = await loadText('payment-inspector.css');
    for (const sel of ['.pi-scrim', '.pm2-panel', '.pm2-seg', '.pm2-result.valid', '.pm-stamp-layer', '.pm-stamp', '.pm2-panel.impact', '.pi-badge.acc']) {
      expect(css).toContain(sel);
    }
    expect(css).toContain('@keyframes pm-stamp-down');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('@media (max-width: 640px)');
  });
});
