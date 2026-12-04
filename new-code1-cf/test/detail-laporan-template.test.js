import { env } from 'cloudflare:test';
import { compile } from '@vue/compiler-dom';
import { describe, it, expect } from 'vitest';

function extractAppTemplate(html) {
  const start = html.indexOf('<div id="app"');
  if (start === -1) throw new Error('#app root not found');
  const scriptStart = html.indexOf('<script src="/gs-shim.js"', start);
  const slice = html.slice(start, scriptStart === -1 ? html.length : scriptStart);
  const re = /<div\b|<\/div>/g;
  let depth = 0;
  let end = -1;
  let m;
  while ((m = re.exec(slice))) {
    if (m[0] === '</div>') {
      depth -= 1;
      if (depth === 0) { end = re.lastIndex; break; }
    } else {
      depth += 1;
    }
  }
  if (end === -1) throw new Error('#app root close not found');
  return slice.slice(0, end);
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

async function loadHtml() {
  const res = await env.ASSETS.fetch(new Request('https://example.com/detail-laporan.html'));
  expect(res.status).toBe(200);
  return res.text();
}

async function loadInspector() {
  const res = await env.ASSETS.fetch(new Request('https://example.com/payment-inspector.js'));
  expect(res.status).toBe(200);
  return res.text();
}

function cssSelectors(html) {
  const css = (html.match(/<style[^>]*>[\s\S]*?<\/style>/g) || [])
    .map((block) => block.replace(/<\/?style[^>]*>/g, ''))
    .join('\n');
  const set = new Set();
  const re = /([^{}]+)\{/g;
  let m;
  while ((m = re.exec(css))) m[1].split(',').forEach((sel) => set.add(sel.trim()));
  return set;
}

describe('detail-laporan template', () => {
  it('compiles without Vue template errors', async () => {
    installDocumentStub();
    const html = await loadHtml();
    const template = extractAppTemplate(html);
    const errors = [];
    compile(template, {
      onError: (e) => errors.push(e.message),
      onWarn: (w) => errors.push('warn: ' + w.message)
    });
    expect(errors).toEqual([]);
  });

  it('renders the kegiatan-level recap with drill-down', async () => {
    const html = await loadHtml();
    expect(html).toContain('baKegiatanRows');
    expect(html).toContain('baKegiatanBiaya');
    expect(html).toContain('progresDots');
    expect(html).toContain('stageTooltip');
    expect(html).toContain('openKelolaBa');
    expect(html).toContain('deleteBaAdmin');
    expect(html).toContain('this.kegiatan = data.kegiatan || []');
    expect(html).toContain('/dosen-picker.js');
    expect(html).toContain('<dosen-picker v-model="kelola.dosenList[i]"');
    expect(html).toContain('DosenPicker.install(app)');
    expect(html).toContain('dosenOptions');
    expect(html).not.toContain('dosenSuggestionsList');
  });

  it('menyediakan drawer Riwayat Proses', async () => {
    const html = await loadHtml();
    expect(html).toContain('Riwayat Proses');
    expect(html).toContain('openRiwayat');
    expect(html).toContain('riwayatEventList');
  });

  it('mendefinisikan seluruh kelas CSS untuk titik progres', async () => {
    const html = await loadHtml();
    const selectors = cssSelectors(html);
    for (const sel of ['.inline-block', '.h-2\\.5', '.w-2\\.5', '.rounded-full', '.bg-emerald-500', '.bg-amber-400', '.bg-slate-200']) {
      expect(selectors.has(sel)).toBe(true);
    }
  });

  it('token & definisi primitif mockup tersedia', async () => {
    const html = await loadHtml();
    for (const s of ['--line:#e7ebf3', '.in-chip {', '.in-badge.acc {', '.in-tbl thead th {', '.in-tbl thead th.text-right {', '.in-bar-fill.y {', '.bgc-table {', '.bgc-badge {', '.lap-card {', '.lap-stat {']) {
      expect(html).toContain(s);
    }
  });

  it('tab switcher & primitif in-* dipakai di markup', async () => {
    const html = await loadHtml();
    expect(html).toContain('in-tab is-active');
    expect(html).toContain('class="in-tbl"');
    expect(html).toContain('class="in-statrow');
  });

  it('primitif in-* lanjutan mockup tersedia', async () => {
    const html = await loadHtml();
    for (const s of ['.in-pageintro {', '.in-avatar {', '.in-celluser {', '.in-docdot {',
      '.in-docdot.on.bukti {', '.in-cards {', '.in-mcard {', '.in-proc {', '.in-basum {',
      '.bgc-bagian-list {', '.bgc-issue-bar {', '.panel-head {', '.in-statrow .ic.indigo {', '.in-bar-fill.brand {']) {
      expect(html).toContain(s);
    }
  });

  it('utilitas Tailwind markup baru terdefinisi di bundle', async () => {
    const html = await loadHtml();
    for (const s of ['.gap-\\[5px\\] {', '.text-\\[10\\.5px\\] {', '.pb-3 {', '.pt-2 {']) {
      expect(html).toContain(s);
    }
    expect(html).not.toContain('.grid-cols-1 {');
  });
});

describe('detail laporan tab rekap (mockup)', () => {
  it('rekap memakai page-intro, pct, avatar, docdot, chip status, kartu mobile', async () => {
    const html = await loadHtml();
    expect(html).toContain('in-pageintro');
    expect(html).toContain('vwInitials');
    expect(html).toContain('vwAvatarColor');
    expect(html).toContain('statusChips');
    expect(html).toContain('in-celluser');
    expect(html).toContain('in-docdot');
    expect(html).toContain('class="in-cards"');
  });
  it('ikon kartu statistik monokrom mengikuti tint (tanpa inline color)', async () => {
    const html = await loadHtml();
    expect(html).toContain('<div class="ic" :class="c.tint"><i :class="c.icon"></i></div>');
    expect(html).not.toContain(':style="{color:c.color}"');
  });
});

describe('detail laporan tab pembayaran', () => {
  it('punya tab Data Pembayaran dengan empat tampilan', async () => {
    const html = await loadHtml();
    expect(html).toContain("key: 'bayar', label: 'Data Pembayaran'");
    expect(html).toContain("activeTab === 'bayar'");
    expect(html).toContain("bayarFilter: { kelengkapan: '', status: '' }");
    expect(html).toContain("bayarSort: { key: 'upload', dir: 'desc' }");
    expect(html).toContain("bayarView: 'tabel'");
    expect(html).toContain("label: 'Antrean'");
    expect(html).toContain("label: 'Papan'");
    expect(html).toContain("label: 'Ringkasan'");
  });
  it('menampilkan label Gratis untuk tagihan nol', async () => {
    const html = await loadHtml();
    expect(html).toContain('function fmtBiaya(num)');
    expect(html).toContain("return n <= 0 ? 'Gratis' : fmtRupiah(n);");
    expect(html).toContain('{{ fmtBiaya(it.biaya) }}');
  });
  it('agregasi pembayaran per pengajuan dan status verifikasi', async () => {
    const html = await loadHtml();
    expect(html).toContain('pembayaranItemsAll()');
    expect(html).toContain('pembayaranFiltered()');
    expect(html).toContain('pembayaranQueue()');
    expect(html).toContain('pembayaranSummary()');
    expect(html).toContain('pembayaranSelisih()');
    expect(html).toContain('it.statusPembayaran');
    expect(html).toContain("p['Status Pembayaran']");
  });
  it('mengurutkan pembayaran berdasarkan waktu unggah bukti terbaru', async () => {
    const html = await loadHtml();
    expect(html).toContain("const dir = this.bayarSort && this.bayarSort.dir === 'asc' ? 1 : -1;");
    expect(html).toContain("const ta = String(a.waktuUploadBukti || '').trim();");
    expect(html).toContain("if (ta && tb) return ta.localeCompare(tb) * dir || byName(a, b);");
    expect(html).not.toContain('return out.sort((a, b) => a.nama.localeCompare(b.nama) || a.npm.localeCompare(b.npm) || a.id.localeCompare(b.id));');
    expect(html).toContain('@click="sortBayar(\'upload\')"');
    expect(html).toContain('sortBayarIcon(key)');
  });
  it('membatasi data pembayaran ke pengajuan Disetujui/ACC', async () => {
    const html = await loadHtml();
    const start = html.indexOf('pembayaranItemsAll()');
    const body = html.slice(start, start + 700);
    expect(body).toContain("if (st !== 'ACC' && st !== 'Disetujui') return;");
    expect(html).toContain('Hanya pengajuan Disetujui/ACC yang ditampilkan.');
    expect(html).toContain('Total tagihan hanya menghitung pengajuan berstatus Disetujui atau ACC.');
  });
  it('menyediakan filter status pembayaran dan reset mengembalikan sort', async () => {
    const html = await loadHtml();
    expect(html).toContain('<option value="belum">Disetujui Belum Bayar</option>');
    expect(html).toContain('<option value="menunggu">Menunggu Verifikasi</option>');
    expect(html).toContain("if (bayarStatus && it.statusPembayaran !== bayarStatus) return false;");
    expect(html).toContain('@click="resetBayarFilter()"');
    expect(html).toContain("this.bayarSort = { key: 'upload', dir: 'desc' };");
  });
  it('menampilkan waktu unggah di tabel, kartu, antrean, dan papan', async () => {
    const html = await loadHtml();
    expect(html).toContain('Diunggah <i class="bi" :class="sortBayarIcon(\'upload\')"></i>');
    expect(html).toContain("{{ it.waktuUploadBukti ? fmtTanggalWaktu(it.waktuUploadBukti) : (it.linkBukti ? 'Tidak tercatat' : '-') }}");
    expect(html).toContain("Diunggah: {{ it.waktuUploadBukti ? fmtTanggalWaktu(it.waktuUploadBukti) : 'Tidak tercatat' }}");
    expect(html).toContain("const ta = String(a.waktuUploadBukti || a.timestamp || '').trim();");
  });
  it('menampilkan semua baris tanpa penanda final/BA', async () => {
    const html = await loadHtml();
    expect(html).toContain('return this.pembayaranFilteredAll;');
    expect(html).toContain("it.statusPembayaran === 'menunggu'");
    expect(html).not.toContain("final: !!p['Pembayaran Final']");
    expect(html).not.toContain('Final/BA');
    expect(html).not.toContain('finalCount');
  });
  it('semua baris dapat diperiksa dan dikoreksi', async () => {
    const html = await loadHtml();
    expect(html).not.toContain('periksa.item.final');
    expect(html).not.toContain('Pembayaran final/BA hanya dapat diperiksa.');
    expect(html).toContain('<payment-inspector');
    const code = await loadInspector();
    expect(code).toContain('openKoreksi');
  });
  it('export memuat status pembayaran dan kolom baru', async () => {
    const html = await loadHtml();
    expect(html).toContain("'Diunggah': it.waktuUploadBukti ? fmtTanggalWaktu(it.waktuUploadBukti) : '',");
    expect(html).toContain("'Status Pembayaran': this.bayarLabel(it.statusPembayaran)");
    expect(html).toContain("'Nominal Dibayar': it.nominal || 0");
    expect(html).toContain("'Kesesuaian': this.bayarKesesuaianLabel(it.kesesuaian)");
    expect(html).not.toContain("'Final/BA'");
    expect(html).toContain("'Link ACC INHAL': it.linkAcc");
    expect(html).toContain("XLSX.utils.book_append_sheet(wb, wsBayar, 'Pembayaran')");
  });
  it('export pembayaran memuat ID dan link BA', async () => {
    const html = await loadHtml();
    expect(html).toContain("'BA Pendukung': (it.baPendukung || []).map(b => b.baId).join(', ')");
    expect(html).toContain("'BA Pelaksanaan': (it.baPelaksanaan || []).map(b => b.baId).join(', ')");
    expect(html).toContain("'Link BA Pendukung'");
    expect(html).toContain("'Link BA Pelaksanaan'");
  });
  it('laporan bagian menyediakan tombol Laporan dan ekspor 12 sheet per bagian', async () => {
    const html = await loadHtml();
    expect(html).toContain('@click="exportBagianSheets"');
    expect(html).toContain('{{ exporting ? \'Menyiapkan...\' : \'Laporan\' }}');
    expect(html).toContain('const BAGIAN_EXPORT_HEADERS = [');
    for (const h of ['Tanggal Daftar/Tanggal Pengajuan', 'NPM', 'Nama Lengkap', 'Blok', 'Kegiatan', 'Detail Kegiatan',
      'Biaya/Tagihan', 'Kesesuaian', 'Dosen', 'Tanggal Pelaksanaan', 'Link Bukti Bayar', 'Link BA Pelaksanaan',
      'Total Pembayaran (Nominal dibayar)', 'Keterangan (dari portal)']) {
      expect(html).toContain("'" + h + "'");
    }
    const start = html.indexOf('exportBagianSheets() {');
    const end = html.indexOf('exportDaftarBa() {', start);
    const body = html.slice(start, end);
    expect(body).toContain('this.bagianAllLabels.slice()');
    expect(body).toContain('xlsxSheetName(label)');
    expect(body).toContain('XLSX.utils.aoa_to_sheet([BAGIAN_EXPORT_HEADERS])');
    expect(body).toContain("setUrlHyperlinks(ws, 'Link Bukti Bayar'");
    expect(body).toContain("setUrlHyperlinks(ws, 'Link BA Pelaksanaan'");
    expect(body).toContain("'Laporan-Bagian-'");
    expect(html).toContain('function xlsxSheetName(name)');
  });
  it('pembayaran memakai band kartu statistik dan kartu mobile', async () => {
    const html = await loadHtml();
    expect(html).toContain('>Total Tagihan (Disetujui)</div>');
    expect(html).toContain('in-mcard');
    expect(html).toContain('bayarColumns');
  });
  it('tautan bukti memakai hover preview file dan klik untuk membuka', async () => {
    const html = await loadHtml();
    expect(html).toContain('@pointerenter="onBuktiEnter($event, it.linkBukti)"');
    expect(html).toContain('@pointerenter="onBuktiEnter($event, p.linkBukti)"');
    expect(html).toContain('@pointerleave="onBuktiLeave"');
    expect(html).toContain('@click.stop="closeBuktiPreview()"');
    expect(html).toContain('Arahkan kursor ke tombol Bukti');
  });
  it('menyediakan panel Periksa, Valid, dan Koreksi ber-audit', async () => {
    const html = await loadHtml();
    expect(html).toContain('<payment-inspector');
    expect(html).toContain('@saved="onPaymentSaved"');
    expect(html).toContain('@close="closePeriksa"');
    expect(html).toContain(':fetch-item="fetchPembayaranItem"');
    expect(html).toContain("run('getPembayaranItem'");
    const code = await loadInspector();
    expect(code).toContain("rpc('verifyPembayaran'");
    expect(code).toContain('expectedRevision: it.revision');
    expect(code).toContain("rpc('correctPembayaran'");
    expect(code).toContain('Alasan Koreksi');
    expect(code).toContain('buka_kembali');
    expect(code).toContain('Koreksi administratif');
  });
  it('panel Periksa memakai segmented Kesesuaian empat pilihan dan helper', async () => {
    const code = await loadInspector();
    expect(code).toContain('pm2-seg');
    expect(code).toContain("pilihKesesuaian(\\'pas\\')");
    expect(code).toContain("pilihKesesuaian(\\'kurang\\')");
    expect(code).toContain("pilihKesesuaian(\\'lebih\\')");
    expect(code).toContain("pilihKesesuaian(\\'gratis\\')");
    expect(code).toContain('periksaHelperClass');
    expect(code).toContain("rpc('gratiskanPembayaran'");
    expect(code).toContain("rpc('correctPembayaran'");
    expect(code).toContain('batal_gratis');
    expect(code).not.toContain('onNominalInput');
    expect(code).toContain('periksaKesesuaianInfo.teks');
    expect(code).toContain('periksaUploadLabel');
    expect(code).toContain('sumberUpload');
    expect(code).toContain('Berkas direset');
    expect(code).toContain('periksaTimeline');
    expect(code).toContain('Pembayaran Valid');
    expect(code).toContain('Pembayaran Gratis');
  });
  it('panel Periksa memakai segmented Kesesuaian empat pilihan dan helper', async () => {
    const code = await loadInspector();
    expect(code).toContain('pm2-seg');
    expect(code).toContain("pilihKesesuaian(\\'pas\\')");
    expect(code).toContain("pilihKesesuaian(\\'kurang\\')");
    expect(code).toContain("pilihKesesuaian(\\'lebih\\')");
    expect(code).toContain("pilihKesesuaian(\\'gratis\\')");
    expect(code).toContain('periksaHelperClass');
    expect(code).toContain("rpc('gratiskanPembayaran'");
    expect(code).toContain("rpc('correctPembayaran'");
    expect(code).toContain('batal_gratis');
    expect(code).not.toContain('onNominalInput');
    expect(code).toContain('periksaKesesuaianInfo.teks');
    expect(code).toContain('periksaUploadLabel');
    expect(code).toContain('sumberUpload');
    expect(code).toContain('Berkas direset');
    expect(code).toContain('periksaTimeline');
    expect(code).toContain('Pembayaran Valid');
    expect(code).toContain('Pembayaran Gratis');
    expect(code).toContain('Batalkan Gratis');
    expect(code).toContain('pm2-result');
  });
  it('periksaKesesuaianInfo adalah computed, bukan method', async () => {
    const html = await loadHtml();
    const start = html.indexOf('const app = createApp({');
    const end = html.indexOf('app.mount(', start);
    const options = html.slice(start, end);
    const target = options.indexOf('periksaKesesuaianInfo()');
    expect(target).toBeGreaterThan(-1);
    const sections = ['computed', 'watch', 'methods']
      .map((name) => ({ name, index: options.indexOf('\n            ' + name + ': {') }))
      .filter((s) => s.index !== -1 && s.index < target)
      .sort((a, b) => b.index - a.index);
    expect(sections.length).toBeGreaterThan(0);
    expect(sections[0].name).toBe('computed');
  });
  it('menampilkan riwayat verifikasi dan koreksi per pengajuan', async () => {
    const html = await loadHtml();
    expect(html).toContain('bayarRevisiFor');
    expect(html).toContain('bayarModeLabel');
    expect(html).toContain('pembayaranRevisi = data.pembayaranRevisi || []');
    const code = await loadInspector();
    expect(code).toContain('Riwayat Verifikasi & Koreksi');
    expect(code).toContain('bayarRevisiFor');
  });
  it('kartu preview file memakai teleport dan mixin bersama', async () => {
    const html = await loadHtml();
    expect(html).toContain('<link href="/bukti-preview.css" rel="stylesheet">');
    expect(html).toContain('<teleport to="body">');
    expect(html).toContain('class="bukti-preview"');
    expect(html).toContain("'is-left': buktiPreview.placement === 'left'");
    expect(html).toContain('@pointerenter="onBuktiCardEnter"');
    expect(html).toContain('@pointerleave="onBuktiCardLeave"');
    expect(html).toContain('Pratinjau tidak tersedia');
    expect(html).toContain('mixins: [AppCommon.buktiPreviewMixin]');
    expect(html).not.toContain('bayarPreviewRow');
    expect(html).not.toContain('onBayarPreviewEnter');
  });
});

describe('detail laporan kejelasan tampilan', () => {
  it('papan periksa menjelaskan status dan cakupan BA', async () => {
    const html = await loadHtml();
    expect(html).toContain('Pemeriksaan {{ bagianSelectionTitle }}');
    expect(html).toContain('cakupan BA PEL');
    expect(html).toContain('Cara memeriksa');
    expect(html).toContain('Arah koreksi BA Pelaksanaan khusus admin');
  });
  it('istilah chip seragam', async () => {
    const html = await loadHtml();
    expect(html).toContain('{{ baKegiatanBaTotal }} BA total');
    expect(html).toContain('{{ baKegiatanRows.length }} kegiatan');
  });
  it('filter global memuat jenis dan pencarian serta filter lokal tidak diduplikasi', async () => {
    const html = await loadHtml();
    const desktopStart = html.indexOf('class="filter-desktop');
    const desktop = html.slice(desktopStart, html.indexOf('filter-mobile-bar', desktopStart));
    expect(desktop).toContain('v-model="filters.jenis"');
    expect(desktop).toContain('v-model="filters.search"');
    expect(desktop).toContain('resetGlobalFilters()');

    const sheetStart = html.indexOf('class="filter-mobile sheet-panel"');
    const sheet = html.slice(sheetStart, html.indexOf('<!-- tab switcher -->', sheetStart));
    expect(sheet).toContain('v-model="filters.jenis"');
    expect(sheet).toContain('v-model="filters.search"');

    for (const s of ['dosenFilter.blok', 'dosenFilter.jenis', 'dosenFilter.from', 'dosenFilter.to',
      'bagianFilter.blok', 'bagianFilter.q', 'baFilter.blok', 'baFilter.q',
      'baListFilter.blok', 'baListFilter.from', 'baListFilter.to', 'baListFilter.q',
      'bayarFilter.q', 'bayarFilter.status']) {
      expect(desktop).not.toContain(s);
      expect(sheet).not.toContain(s);
    }
    expect(html).toContain('bayarFilter.kelengkapan');
    expect(html).toContain('v-model="bayarFilter.status"');
    expect(html).toContain('showGlobalFilters');
    expect(html).toContain('Filter jadwal terpisah dari filter laporan.');
    expect(html).toContain("['from', 'to', 'blok', 'status', 'jenis', 'search']");
  });
  it('filter global dipakai bersama oleh filteredRows', async () => {
    const html = await loadHtml();
    expect(html).toContain('rowMatchesGlobal(p');
    const start = html.indexOf('filteredRows()');
    const end = html.indexOf('filteredBa()', start);
    expect(html.slice(start, end)).toContain('rowMatchesGlobal');
  });
  it('pencarian global menjangkau jenis dan detail kegiatan', async () => {
    const html = await loadHtml();
    const start = html.indexOf('rowMatchesGlobal(p, opts) {');
    const end = html.indexOf('rowForUnitPeserta(p)', start);
    const block = html.slice(start, end);
    expect(block).toContain('o.details');
    expect(block).toContain("p['Jenis Kegiatan']");
    const rowsStart = html.indexOf('filteredRows()');
    const rowsEnd = html.indexOf('filteredBa()', rowsStart);
    expect(html.slice(rowsStart, rowsEnd)).toContain('details: r.details');
    const payStart = html.indexOf('bayarMatches(it) {');
    const payEnd = html.indexOf('bayarColumnItems(', payStart);
    expect(html.slice(payStart, payEnd)).toContain('it.detail');
  });
  it('reset filter global mengosongkan enam field dan bagian', async () => {
    const html = await loadHtml();
    const start = html.indexOf('resetGlobalFilters() {');
    const end = html.indexOf('animateNumbers()', start);
    const block = html.slice(start, end);
    for (const s of ['this.filters.from', 'this.filters.to', 'this.filters.blok',
      'this.filters.status', 'this.filters.jenis', 'this.filters.search', 'this.filters.bagian']) {
      expect(block).toContain(s);
    }
  });
});

describe('detail laporan filter mobile (bottom sheet ala dashboard)', () => {
  it('menyediakan mini-bar filter dan sheet bawah', async () => {
    const html = await loadHtml();
    expect(html).toContain('filter-mobile-bar');
    expect(html).toContain('filterSheetOpen');
    expect(html).toContain('class="filter-mobile sheet-overlay"');
    expect(html).toContain('class="filter-mobile sheet-panel"');
    expect(html).toContain('Filter Laporan');
  });
  it('kartu filter desktop hanya tampil di layar besar', async () => {
    const html = await loadHtml();
    expect(html).toContain('class="filter-desktop z-30 mb-4 lap-card"');
    const selectors = cssSelectors(html);
    for (const sel of ['.filter-desktop', '.filter-mobile-bar', '.sheet-overlay', '.sheet-panel', '.sheet-handle']) {
      expect(selectors.has(sel)).toBe(true);
    }
  });
  it('menyediakan hitungan filter aktif dan reset filter global', async () => {
    const html = await loadHtml();
    expect(html).toContain('activeFilterCount');
    expect(html).toContain('resetGlobalFilters()');
    expect(html).toContain('scroll-margin-top');
  });
});

describe('modal Kelola BA', () => {
  it('menampilkan ikon pada field Tanggal Pelaksanaan dan Jam', async () => {
    const html = await loadHtml();
    expect(html).toContain('bi bi-calendar3 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400');
    expect(html).toContain('bi bi-clock pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400');
    expect(html).toContain('v-model="kelola.tanggal" type="date" class="input pl-10 cursor-pointer"');
    expect(html).toContain('v-model="kelola.jam" type="time" class="input pl-10 cursor-pointer"');
  });
  it('menyembunyikan field Dosen untuk BA Pendukung (Admin)', async () => {
    const html = await loadHtml();
    expect(html).toContain("v-if=\"kelola.sumber !== 'Admin'\" class=\"relative sm:col-span-2\"");
  });
  it('memakai modal-scroll agar isi Kelola BA dapat digeser', async () => {
    const html = await loadHtml();
    expect(html).toContain('.modal-scroll {');
    expect(html).toContain('overflow: auto;');
    expect(html).toContain('overscroll-behavior: contain;');
    expect(html).toContain('class="modal-scroll w-full max-w-md rounded-2xl bg-white p-5 shadow-lift"');
  });
});

describe('detail laporan komponen ExpandedDetail', () => {
  it('menyediakan safeUrl pada methods agar href aman tanpa error runtime', async () => {
    const html = await loadHtml();
    expect(html).toContain('function safeUrl(v) {');
    expect(html).toContain('methods: { fmtTanggal, fmtRupiah, fmtBiaya, safeUrl }');
  });
});

describe('detail laporan kolom Sumber', () => {
  it('menampilkan kolom Sumber pada tabel Rekap', async () => {
    const html = await loadHtml();
    expect(html).toContain('<th class="px-3 py-3 font-semibold">Sumber</th>');
    expect(html).toContain("(r.pengajuan.Sumber || '').trim() === 'Manual'");
    expect(html).toContain('>Portal</span>');
  });
  it('menyertakan Sumber pada export xlsx Rekap', async () => {
    const html = await loadHtml();
    expect(html).toContain("Sumber: p.Sumber || 'Portal'");
  });
});

describe('detail laporan kolom Detail Kegiatan pada export xlsx', () => {
  it('menyertakan kolom Detail Kegiatan (Pilihan) di sheet Pembayaran Detail', async () => {
    const html = await loadHtml();
    expect(html).toContain("'Detail Kegiatan': it.detail || ''");
  });
  it('menyertakan kolom Detail Kegiatan (Pilihan) di sheet Rekap', async () => {
    const html = await loadHtml();
    expect(html).toContain("'Detail Kegiatan': (r.details || [])");
  });
  it('mengambil Detail Kegiatan dari Pilihan detail pengajuan', async () => {
    const html = await loadHtml();
    expect(html).toContain("const isi = String(d.Detail || '').trim();");
  });
});

describe('detail laporan export xlsx hyperlink bergaya', () => {
  it('menulis hyperlink dengan gaya biru + underline tanpa dependensi baru', async () => {
    const html = await loadHtml();
    expect(html).toContain("writeXlsxStyled(wb, 'Laporan-INHAL-'");
    expect(html).toContain("writeXlsxStyled(wb, 'Rekap-Berita-Acara-'");
    expect(html).toContain('function writeXlsxStyled');
    expect(html).toContain('function xlsxPatchSheet');
    expect(html).toContain('function xlsxBuildZip');
    expect(html).toContain('compression: false');
    expect(html).toContain('<color rgb="FF0563C1"/>');
    expect(html).toContain('applyFont="1"');
  });
  it('tetap tidak memakai XLSX.writeFile pada export yang memiliki hyperlink', async () => {
    const html = await loadHtml();
    expect(html).not.toContain("XLSX.writeFile(wb, 'Laporan-INHAL-'");
    expect(html).not.toContain("XLSX.writeFile(wb, 'Rekap-Berita-Acara-'");
  });
});

describe('detail laporan app shell (ala dashboard)', () => {
  it('mendefinisikan CSS shell responsif di blok style inline', async () => {
    const html = await loadHtml();
    const selectors = cssSelectors(html);
    for (const sel of ['.app-shell', '.sidebar-aside', '.main-wrap', '.content-wrap', '.sidebar-toggle', '.bottom-nav', '.bnav-btn', '.fab-btn', '.sheet-panel', '.sheet-item', '.topbar-search', '.topbar-bell', '.bg-sidebar', '.stat-trend']) {
      expect(selectors.has(sel)).toBe(true);
    }
  });
  it('konten melebar penuh di desktop', async () => {
    const html = await loadHtml();
    expect(html).toContain('.content-wrap { width: 100%; max-width: none;');
  });
});

describe('detail laporan shell interaktif', () => {
  it('menyediakan state dan aksi shell', async () => {
    const html = await loadHtml();
    expect(html).toContain('sidebarCollapsed: true');
    expect(html).toContain('sidebarOpen: false');
    expect(html).toContain('mobileMenuOpen: false');
    expect(html).toContain('this.sidebarCollapsed = !this.sidebarCollapsed');
  });
});

describe('detail laporan struktur tab terjaga setelah restyle', () => {
  it('pertahankan donut, matriks, dan kolom Aksi', async () => {
    const html = await loadHtml();
    expect(html).toContain('Distribusi Status');
    expect(html).toContain('stroke-dasharray');
    expect(html).toContain('Pilih dosen, lalu saring blok dan detail kegiatan.');
    expect(html).toContain('>Aksi</th>');
    expect(html).toContain('btn-acc');
    expect(html).toContain('btn-bukti');
    expect(html).toContain('lap-card');
    expect(html).toContain('lap-stat');
    expect(html).toContain('lap-chip');
    expect(html).toContain('lap-th');
  });
});

describe('detail laporan memakai app shell', () => {
  it('merender sidebar, topbar, dan bottom-nav', async () => {
    const html = await loadHtml();
    expect(html).toContain('class="app-shell font-sans text-ink antialiased"');
    expect(html).toContain('@mouseenter="sidebarHovered = true"');
    expect(html).toContain('applyShellClasses()');
    expect(html).toContain("el.classList.toggle('sidebar-collapsed'");
    expect(html).toContain("el.classList.toggle('sidebar-hovered'");
    expect(html).toContain('sidebar-aside');
    expect(html).toContain('main-wrap');
    expect(html).toContain('content-wrap');
    expect(html).toContain('sidebar-toggle');
    expect(html).toContain('bottom-nav');
    expect(html).toContain('bnav-btn');
    expect(html).toContain('bottom-nav-track');
    expect(html).toContain('topbar-search');
    expect(html).toContain('sheet-item');
  });

  it('bottom nav 4 item sesuai mockup tanpa FAB', async () => {
    const html = await loadHtml();
    expect(html).not.toContain('repeat(6, minmax');
    expect(html).not.toContain('fab-btn lg:hidden');
  });
});

describe('detail laporan responsif', () => {
  it('bottom-nav/FAB hanya layar kecil, sidebar layar besar', async () => {
    const html = await loadHtml();
    const selectors = cssSelectors(html);
    expect(selectors.has('.bottom-nav')).toBe(true);
    expect(selectors.has('.fab-btn')).toBe(true);
    expect(html).toContain('class="bottom-nav lg:hidden"');
  });
});

describe('detail laporan export Berita Acara (Admin + Bagian)', () => {
  it('menggabungkan BA Pendukung (Admin) dan BA Pelaksanaan (Bagian)', async () => {
    const html = await loadHtml();
    expect(html).toContain('baExportRows(');
    expect(html).toContain('baReportRows(');
    expect(html).toContain("(this.kegiatan || []).forEach(u => (u.baPendukung || []).forEach");
    expect(html).toContain("(this.beritaAcara || []).forEach(b => add(b, 'Pelaksanaan'))");
  });
  it('menambahkan kolom Jenis BA dan header tetap ada saat data kosong', async () => {
    const html = await loadHtml();
    expect(html).toContain("'Jenis BA'");
    expect(html).toContain('BA_EXPORT_HEADERS');
    expect(html).toContain('function baExportSheet');
    expect(html).toContain('XLSX.utils.aoa_to_sheet([BA_EXPORT_HEADERS])');
  });
  it('mempertahankan penamaan sheet', async () => {
    const html = await loadHtml();
    expect(html).toContain("'Berita Acara'");
    expect(html).toContain("'Detail BA'");
    expect(html).toContain("'Rekap BA'");
  });
});

describe('detail laporan tab dosen (mockup)', () => {
  it('memakai modul laporan dosen untuk agregasi sesi', async () => {
    const html = await loadHtml();
    expect(html).toContain('<script src="/dosen-report.js"></script>');
    expect(html).toContain('DosenReport.buildDosenReport');
    expect(html).toContain('dosenReportBaList() {');
    expect(html).toContain('dosenReportJadwalList() {');
    expect(html).toContain('baAuditByBaId() {');
    expect(html).toContain('jenisByKegiatanKey() {');
  });

  it('menampilkan master-detail dosen, KPI, dan panel pemeriksaan data', async () => {
    const html = await loadHtml();
    expect(html).toContain('dosenViewDetails');
    expect(html).toContain('dosenViewStats');
    expect(html).toContain('Rencana dosen tampil:');
    expect(html).toContain('Rencana global:');
    expect(html).toContain('Pemeriksaan Data Dosen');
    expect(html).toContain('dosenDetailTanggal(d)');
    expect(html).toContain('exportDosenReport');
    expect(html).toContain("'Laporan' }}");
  });

  it('mengekspor laporan dosen beserta sheet BA tanpa dosen', async () => {
    const html = await loadHtml();
    expect(html).toContain('exportDosenReport() {');
    expect(html).toContain("'Rekap Dosen'");
    expect(html).toContain("'Detail Kegiatan'");
    expect(html).toContain("'Detail BA'");
    expect(html).toContain("'BA Tanpa Dosen'");
    expect(html).toContain('dosenTanpaBaRows');
    expect(html).not.toContain('exportDosenMatrix');
  });

  it('empat ringkasan dosen tampil mendatar tanpa bar chart sesi', async () => {
    const html = await loadHtml();
    expect(html).toContain('dosen-statgrid');
    expect(html).toContain('Peserta unik');
    expect(html).not.toContain('Sesi Pelaksanaan per Dosen');
    expect(html).not.toContain('dosenBaBars');
  });

  it('master-detail dosen memakai detail kegiatan dan saringan blok', async () => {
    const html = await loadHtml();
    expect(html).toContain('DosenReport.buildDosenReport');
    expect(html).toContain('dosenViewBlokOptions');
    expect(html).toContain('dosenViewKegiatanOptions');
    expect(html).toContain('dosenViewDetails');
    expect(html).toContain('dosenViewBaRows');
    expect(html).toContain('Rencana global: {{ dosenReport.totals.baRencanaGlobal }}');
    expect(html).not.toContain('{{ b.value }} BA');
  });

  it('menyediakan pemilih Sesi Jadwal untuk koreksi BA', async () => {
    const html = await loadHtml();
    expect(html).toContain("kegiatanKey: '', jadwalIds: []");
    expect(html).toContain('kelolaSesiOptions');
    expect(html).toContain('toggleKelolaSesi(s.id)');
    expect(html).toContain('dropKelolaSesiTidakAktif');
    expect(html).toContain(`:disabled="!!s.baId && s.baId !== kelola.baId"`);
    expect(html).toContain('pesertaDirty: false');
    expect(html).toContain("@change=\"kelola.pesertaDirty = true\"");
    expect(html).toContain('payload.jadwalIds = (Array.isArray(k.jadwalIds) ? k.jadwalIds : []).slice();');
    expect(html).toContain('this.kelola.tanggal = String(first.tanggal).slice(0, 10);');
  });

  it('menyediakan menu perbaikan data dosen khusus admin', async () => {
    const html = await loadHtml();
    expect(html).toContain('Menu Perbaikan Data Dosen');
    expect(html).toContain('openPerbaikanDosen');
    expect(html).toContain('perbaikanDosenRows');
    expect(html).toContain('Rapikan Nama');
    expect(html).toContain('applyRapikanNama');
    expect(html).toContain('v-if="loggedIn && perbaikanDosen.open"');
    expect(html).toContain('Cara membaca temuan');
    expect(html).toContain('Cara memperbaiki');
  });

  it('menyediakan menu perbaikan laporan bagian khusus admin', async () => {
    const html = await loadHtml();
    expect(html).toContain('Menu Perbaikan Laporan Bagian');
    expect(html).toContain('openPerbaikanBagian');
    expect(html).toContain('bagianPerbaikanRows');
    expect(html).toContain('v-if="loggedIn && perbaikanBagian.open"');
    expect(html).toContain('bagianSesiFindings');
    expect(html).toContain('perbaikiBagianDariMenu');
    expect(html).toContain('Tanggal BA harus sama dengan sesi paling awal');
    expect(html).toContain("type: 'pesertaSesi'");
    expect(html).toContain("if (q.type === 'pesertaSesi') return 'Atur Peserta Sesi'");
    expect(html).toContain('openAturPesertaSesi');
  });

  it('daftar ID BA dapat diklik untuk memeriksa dan mengoreksi data', async () => {
    const html = await loadHtml();
    expect(html).toContain('dosenViewBaRows');
    expect(html).toContain('@click="openKelolaBaById(d.baId)"');
    expect(html).toContain('@click="openKelolaBaById(q.baId)"');
    expect(html).toContain('openKelolaBaById(baId) {');
    expect(html).toContain('this.openKelolaBa(id, sumber || undefined);');
  });
});

describe('detail laporan tab bagian (mockup)', () => {
  it('bagian memakai papan periksa dengan checklist dan filter isu', async () => {
    const html = await loadHtml();
    expect(html).toContain('class="bgc-table"');
    expect(html).toContain(`<template v-for="row in pagerRows('bagian', bagianChecklistRows)" :key="row.uid">`);
    expect(html).toContain('bagianIssueOptions');
    expect(html).toContain('bagianChecklist(row)');
    expect(html).toContain('periksaBagianRow(row)');
  });
});

describe('detail laporan tab berita acara (mockup)', () => {
  it('BA memakai band ringkasan basum dan kartu mobile', async () => {
    const html = await loadHtml();
    expect(html).toContain('class="in-basum"');
    expect(html).toContain('>BA Pelaksanaan</div>');
    expect(html).toContain('in-mcard');
  });
});

describe('sisa status pembayaran Diterima', () => {
  it('detail-laporan tidak memuat agregat pembayaran Diterima', async () => {
    const html = await loadHtml();
    expect(html).not.toContain('totalDiterima');
    expect(html).not.toContain('bayarDiterima');
  });
});

describe('detail laporan tiga halaman (ringkas / analitis / cetak)', () => {
  it('menyediakan mode halaman dan navigasinya', async () => {
    const html = await loadHtml();
    expect(html).toContain("laporanMode: 'ringkas'");
    expect(html).toContain('switchLaporanMode');
    expect(html).toContain('printLaporan');
    expect(html).toContain('Ringkas');
    expect(html).toContain('Analitis');
    expect(html).toContain('Cetak');
  });

  it('ringkas memakai agregat kegiatan, peserta, honor, dan berkas', async () => {
    const html = await loadHtml();
    for (const s of ['ringkasKegiatanAll', 'ringkasRecent', 'ringkasStats', 'ringkasTindakan', 'ringkasByBlok']) {
      expect(html).toContain(s);
    }
    expect(html).toContain('Berkas lengkap');
    expect(html).toContain('Kegiatan terbaru');
    expect(html).toContain('Distribusi Status');
  });

  it('tab analitis lama tetap tersedia', async () => {
    const html = await loadHtml();
    for (const s of ["key: 'rekap'", "key: 'dosen'", "key: 'bagian'", "key: 'ba'", "key: 'jadwal'", "key: 'bayar'"]) {
      expect(html).toContain(s);
    }
    expect(html).toContain("laporanMode === 'analitis'");
  });

  it('cetak memakai lembar cetak dan pengaturan dokumen', async () => {
    const html = await loadHtml();
    for (const s of ['print-sheet', 'cetak.jenis', 'cetakPreflight', 'cetakRekapBlok', 'cetakRincian', 'Pengaturan dokumen', '@page']) {
      expect(html).toContain(s);
    }
    expect(html).toContain("cetak: { jenis: 'lengkap', kop: true, ttd: true }");
    expect(html).toContain('window.print');
  });
});

describe('detail-laporan cache bootstrap (Level 0B)', () => {
  it('menyimpan cache getLaporanBootstrap per token dengan TTL dan batas ukuran', async () => {
    const html = await loadHtml();
    expect(html).toContain('const BOOTSTRAP_CACHE_TTL_MS = 10 * 60 * 1000');
    expect(html).toContain('const BOOTSTRAP_CACHE_MAX_BYTES = 2 * 1024 * 1024');
    expect(html).toContain("return 'inhal_laporan_bootstrap_v1_' + String(token || '');");
    expect(html).toContain('function readBootstrapCache(token)');
    expect(html).toContain('function writeBootstrapCache(token, data)');
    expect(html).toContain("const size = (typeof Blob !== 'undefined')");
  });

  it('memakai cache saat mount dan memvalidasi sesi lewat mfaStatus', async () => {
    const html = await loadHtml();
    expect(html).toContain('const cached = (!force && token) ? readBootstrapCache(token) : null');
    expect(html).toContain("await this.run('mfaStatus')");
    expect(html).toContain('if (cached) {');
    expect(html).toContain('this.applyLaporan(cached.data);');
  });

  it('tombol muat ulang memaksa fetch dan aksi tulis memakai loadData(true)', async () => {
    const html = await loadHtml();
    expect(html).toContain('@click="loadData(true)"');
    expect(html).toContain('await this.loadData(true);');
    expect(html).toContain('if (!READ_ONLY_RPCS.has(fn)) clearBootstrapCache();');
  });
});
