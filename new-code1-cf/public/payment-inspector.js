(function (root) {
  'use strict';

  function ac() {
    return (root && root.AppCommon) || {};
  }

  var TEMPLATE =
    '<div v-if="it" class="pi-scrim" @click.self="close">' +
    '  <aside class="pm2-panel" :class="{ impact: stamp }" role="dialog" aria-modal="true" aria-labelledby="paymentInspectorTitle">' +
    '    <div class="pm2-head">' +
    '      <div class="min-w-0">' +
    '        <div class="pm2-eyebrow">Periksa Pembayaran</div>' +
    '        <div id="paymentInspectorTitle" class="pm2-name">{{ it.nama }}</div>' +
    '        <div class="pm2-meta">{{ it.npm }}<span class="dot">·</span>{{ it.jenis }}<span v-if="it.detail"> · {{ it.detail }}</span></div>' +
    '      </div>' +
    '      <button type="button" class="pm2-close" aria-label="Tutup" @click="close"><i class="bi bi-x-lg"></i></button>' +
    '    </div>' +
    '    <div class="pm2-body">' +
    '      <div v-if="loadError" class="pm2-warn"><i class="bi bi-exclamation-triangle"></i><div>{{ loadError }}</div></div>' +
    '      <div class="pm2-statgrid">' +
    '        <div class="pm2-stat"><div class="k">Tagihan</div><div class="v" :class="{ gratis: (Number(it.biaya) || 0) <= 0 }">{{ fmtBiaya(it.biaya) }}</div></div>' +
    '        <div class="pm2-stat"><div class="k">Status</div><div class="v"><span :class="bayarBadgeCls(it.statusPembayaran)">{{ bayarLabel(it.statusPembayaran) }}</span></div></div>' +
    '        <div class="pm2-stat"><div class="k">Blok</div><div class="v">{{ it.blok }}</div></div>' +
    '        <div class="pm2-stat"><div class="k">Revisi</div><div class="v">{{ it.revision }}</div></div>' +
    '        <div class="pm2-stat"><div class="k">Bukti</div><div class="v"><a v-if="it.linkBukti" :href="safeUrl(it.linkBukti)" target="_blank" rel="noopener noreferrer" class="pm2-buktilink" @pointerenter="$emit(\'bukti-enter\', $event, it.linkBukti, \'Bukti Bayar\')" @pointerleave="$emit(\'bukti-leave\')" @click.stop="$emit(\'bukti-close\')">Lihat <i class="bi bi-eye"></i></a><span v-else class="text-slate-400">-</span></div></div>' +
    '      </div>' +

    '      <div v-if="mode === \'view\' && it.statusPembayaran === \'valid\'" class="pm2-section">' +
    '        <div class="pm2-result valid">' +
    '          <div class="pm2-result-head">' +
    '            <div class="pm2-result-ic ok"><i class="bi bi-patch-check-fill"></i></div>' +
    '            <div><h3>Pembayaran Valid</h3><div class="sub">Status pengajuan menjadi ACC · surat final terkirim</div></div>' +
    '          </div>' +
    '          <div class="pm2-kv">' +
    '            <div><div class="k">Nominal Diterima</div><div class="v">{{ fmtBiaya(it.nominal) }}</div></div>' +
    '            <div><div class="k">Kesesuaian</div><div class="v">{{ bayarKesesuaianLabel(it.kesesuaian) }}</div></div>' +
    '            <div><div class="k">Tanggal Bayar</div><div class="v">{{ it.tanggalBayar ? fmtTanggal(it.tanggalBayar) : \'-\' }}</div></div>' +
    '            <div><div class="k">Metode</div><div class="v">{{ it.metode || \'-\' }}</div></div>' +
    '            <div><div class="k">Diverifikasi Oleh</div><div class="v">{{ it.verifiedBy || \'-\' }}</div></div>' +
    '            <div><div class="k">Waktu Verifikasi</div><div class="v">{{ it.verifiedAt ? fmtTanggalWaktu(it.verifiedAt) : \'-\' }}</div></div>' +
    '          </div>' +
    '          <div v-if="it.catatanVerifikasi" class="pm2-catatan"><div class="k">Catatan Verifikasi (internal)</div><div class="v">{{ it.catatanVerifikasi }}</div></div>' +
    '        </div>' +
    '        <div class="pm2-foot">' +
    '          <div class="hint"></div>' +
    '          <button type="button" class="pm2-btn ghost" @click="close">Tutup</button>' +
    '          <button type="button" class="pm2-btn primary" @click="openKoreksi"><i class="bi bi-pencil-square"></i> Koreksi</button>' +
    '        </div>' +
    '      </div>' +

    '      <div v-else-if="mode === \'view\' && it.statusPembayaran === \'gratis\'" class="pm2-section">' +
    '        <div class="pm2-result free">' +
    '          <div class="pm2-result-head">' +
    '            <div class="pm2-result-ic gift"><i class="bi bi-gift-fill"></i></div>' +
    '            <div><h3>Pembayaran Gratis</h3><div class="sub">Tagihan dijadikan Rp 0 · status ACC · surat final dikirim otomatis</div></div>' +
    '          </div>' +
    '          <div class="pm2-kv">' +
    '            <div><div class="k">Tagihan</div><div class="v" style="color:#059669">Gratis (Rp 0)</div></div>' +
    '            <div><div class="k">Nominal Dibayar</div><div class="v">{{ fmtBiaya(it.nominal) }}</div></div>' +
    '            <div><div class="k">Status Pengajuan</div><div class="v">ACC</div></div>' +
    '            <div><div class="k">Surat Final</div><div class="v"><a v-if="it.linkAcc" :href="safeUrl(it.linkAcc)" target="_blank" rel="noopener noreferrer" class="underline">Tersedia</a><span v-else>Terkirim (PDF)</span></div></div>' +
    '            <div><div class="k">Ditetapkan Oleh</div><div class="v">{{ it.verifiedBy || \'-\' }}</div></div>' +
    '            <div><div class="k">Waktu</div><div class="v">{{ it.verifiedAt ? fmtTanggalWaktu(it.verifiedAt) : \'-\' }}</div></div>' +
    '          </div>' +
    '          <div v-if="it.catatanVerifikasi" class="pm2-catatan"><div class="k">Catatan Verifikasi (internal)</div><div class="v">{{ it.catatanVerifikasi }}</div></div>' +
    '          <div class="pm2-catatan row">' +
    '            <div><div class="k">Bukti Bayar</div><div class="v">Opsional — boleh diunggah bila diperlukan</div></div>' +
    '            <a v-if="it.linkBukti" :href="safeUrl(it.linkBukti)" target="_blank" rel="noopener noreferrer" class="pm2-buktilink" style="white-space:nowrap" @pointerenter="$emit(\'bukti-enter\', $event, it.linkBukti, \'Bukti Bayar\')" @pointerleave="$emit(\'bukti-leave\')" @click.stop="$emit(\'bukti-close\')">Lihat <i class="bi bi-eye"></i></a>' +
    '            <span v-else class="text-slate-400">-</span>' +
    '          </div>' +
    '        </div>' +
    '        <div class="pm2-foot">' +
    '          <div class="hint"><i class="bi bi-lock"></i> Gratis tidak dapat diubah lewat validasi biasa</div>' +
    '          <button type="button" class="pm2-btn ghost" @click="close">Tutup</button>' +
    '          <button type="button" class="pm2-btn primary" @click="openKoreksi"><i class="bi bi-pencil-square"></i> Koreksi</button>' +
    '        </div>' +
    '      </div>' +

    '      <div v-else-if="mode === \'view\'" class="pm2-section">' +
    '        <div class="pm2-sec-title"><i class="bi bi-shield-check"></i> Pemeriksaan Pembayaran</div>' +
    '        <div class="pm2-label">Kesesuaian <span class="req">*</span></div>' +
    '        <div class="pm2-seg">' +
    '          <button type="button" :class="{ on: form.kesesuaian === \'pas\' }" @click="pilihKesesuaian(\'pas\')"><i class="bi bi-equals"></i> Pas</button>' +
    '          <button type="button" :class="{ on: form.kesesuaian === \'kurang\' }" @click="pilihKesesuaian(\'kurang\')"><i class="bi bi-arrow-down"></i> Kurang</button>' +
    '          <button type="button" :class="{ on: form.kesesuaian === \'lebih\' }" @click="pilihKesesuaian(\'lebih\')"><i class="bi bi-arrow-up"></i> Lebih</button>' +
    '          <button type="button" :class="{ on: form.kesesuaian === \'gratis\', free: form.kesesuaian === \'gratis\' }" @click="pilihKesesuaian(\'gratis\')"><i class="bi bi-gift"></i> Gratis</button>' +
    '        </div>' +
    '        <div class="pm2-grid2 pm2-mt">' +
    '          <div class="pm2-field"><div class="pm2-label">Nominal Diterima <span v-if="form.kesesuaian !== \'gratis\'" class="req">*</span></div><input v-model="form.nominal" type="number" min="0" class="pm2-input" :disabled="form.kesesuaian === \'gratis\'"></div>' +
    '          <div class="pm2-field"><div class="pm2-label">Tagihan</div><div class="pm2-readout"><span class="k">Total</span><span class="v">{{ fmtRupiah(it.biaya) }}</span></div></div>' +
    '          <div v-if="form.kesesuaian !== \'gratis\'" class="pm2-field"><div class="pm2-label">Tanggal Bayar <span class="req">*</span></div><input v-model="form.tanggal" type="date" class="pm2-input"></div>' +
    '          <div v-if="form.kesesuaian !== \'gratis\'" class="pm2-field"><div class="pm2-label">Metode</div><input v-model="form.metode" type="text" class="pm2-input" placeholder="Transfer, tunai, ..."></div>' +
    '        </div>' +
    '        <div class="pm2-helper" :class="periksaHelperClass"><i class="bi" :class="periksaHelperIcon"></i><div>{{ periksaKesesuaianInfo.teks }}</div></div>' +
    '        <div class="pm2-field pm2-mt">' +
    '          <div class="pm2-label">Catatan Verifikasi</div>' +
    '          <textarea v-model="form.catatan" rows="2" class="pm2-input" placeholder="Opsional — catatan internal pemeriksaan"></textarea>' +
    '          <div class="pm2-note"><i class="bi bi-lock"></i> Internal. Tidak dikirim ke mahasiswa (PDF memakai Catatan Admin).</div>' +
    '        </div>' +
    '        <div v-if="it.uploadResetAt" class="pm2-warn"><i class="bi bi-arrow-counterclockwise"></i><div>Berkas direset {{ fmtTanggalWaktu(it.uploadResetAt) }} oleh {{ it.uploadResetBy || \'Admin\' }}.<span v-if="it.uploadResetNote"> Catatan: {{ it.uploadResetNote }}</span></div></div>' +
    '        <div class="pm2-foot">' +
    '          <div class="hint"><i class="bi bi-info-circle"></i> Tombol tetap "Valid" sebagai penanda sudah diperiksa</div>' +
    '          <button type="button" class="pm2-btn ghost" @click="close">Tutup</button>' +
    '          <button type="button" class="pm2-btn primary" :disabled="saving" @click="submitValid"><i class="bi bi-check2-circle"></i>{{ saving ? \' Menyimpan...\' : \' Valid\' }}</button>' +
    '        </div>' +
    '      </div>' +

    '      <div v-else class="pm2-section">' +
    '        <div class="pm2-sec-title"><i class="bi bi-arrow-counterclockwise"></i> {{ it.statusPembayaran === \'gratis\' ? \'Koreksi Pembayaran Gratis\' : \'Koreksi Pembayaran\' }}</div>' +
    '        <div class="pm2-warn"><i class="bi bi-exclamation-triangle"></i><div>Koreksi <b>tidak mengirim email</b>. Semua admin Keuangan boleh melakukan koreksi.</div></div>' +
    '        <div v-if="it.statusPembayaran === \'gratis\'" class="pm2-opt sel pm2-mt" style="cursor:default"><div class="radio"></div><div><div class="t">Batalkan Gratis</div><div class="s">Biaya kembali ke MasterBiaya, status pengajuan menjadi Disetujui, dan tautan PDF final dikosongkan agar bisa diterbitkan ulang setelah pembayaran divalidasi.</div></div></div>' +
    '        <template v-else>' +
    '          <div class="pm2-grid2 pm2-mt">' +
    '            <label class="pm2-opt" :class="{ sel: koreksi.mode === \'administratif\' }"><input v-model="koreksi.mode" type="radio" value="administratif" class="hidden"><div class="radio"></div><div><div class="t">Koreksi administratif</div><div class="s">Ubah tanggal, metode, atau catatan. Status tetap Valid.</div></div></label>' +
    '            <label class="pm2-opt" :class="{ sel: koreksi.mode === \'buka_kembali\' }"><input v-model="koreksi.mode" type="radio" value="buka_kembali" class="hidden"><div class="radio"></div><div><div class="t">Buka kembali</div><div class="s">Kembalikan ke antrean verifikasi. Status menjadi Disetujui.</div></div></label>' +
    '          </div>' +
    '          <div v-if="koreksi.mode === \'administratif\'" class="pm2-grid2 pm2-mt">' +
    '            <div class="pm2-field"><div class="pm2-label">Tanggal Bayar</div><input v-model="koreksi.tanggal" type="date" class="pm2-input"></div>' +
    '            <div class="pm2-field"><div class="pm2-label">Metode</div><input v-model="koreksi.metode" type="text" class="pm2-input"></div>' +
    '          </div>' +
    '          <div v-if="koreksi.mode === \'administratif\'" class="pm2-field pm2-mt"><div class="pm2-label">Catatan Verifikasi</div><textarea v-model="koreksi.catatan" rows="2" class="pm2-input"></textarea></div>' +
    '        </template>' +
    '        <div class="pm2-field pm2-mt">' +
    '          <div class="pm2-label">Alasan Koreksi <span class="req">*</span></div>' +
    '          <textarea v-model="koreksi.alasan" rows="3" class="pm2-input" placeholder="Wajib diisi minimal 5 karakter"></textarea>' +
    '          <div class="pm2-reqline"><span class="req">*</span> Wajib — tercatat di riwayat verifikasi &amp; audit.</div>' +
    '        </div>' +
    '        <div class="pm2-foot">' +
    '          <div class="hint"></div>' +
    '          <button type="button" class="pm2-btn ghost" @click="mode = \'view\'">Batal</button>' +
    '          <button type="button" class="pm2-btn danger" :disabled="koreksi.saving" @click="submitKoreksi"><i class="bi bi-arrow-counterclockwise"></i>{{ it.statusPembayaran === \'gratis\' ? \' Batalkan Gratis\' : \' Simpan Koreksi\' }}</button>' +
    '        </div>' +
    '      </div>' +

    '      <div v-if="it.statusPembayaran !== \'gratis\'" class="pm2-section">' +
    '        <div class="pm2-sec-title"><i class="bi bi-diagram-3"></i> Alur Berkas</div>' +
    '        <div class="space-y-2 text-xs">' +
    '          <div v-for="step in periksaTimeline(it)" :key="\'step-\' + step.label" class="flex items-start gap-2">' +
    '            <i class="bi text-slate-300" :class="step.icon"></i>' +
    '            <div class="flex-1"><div class="font-semibold text-slate-700">{{ step.label }}</div><div class="text-slate-500">{{ step.value }}</div></div>' +
    '          </div>' +
    '        </div>' +
    '      </div>' +

    '      <div class="pm2-section">' +
    '        <div class="pm2-sec-title"><i class="bi bi-clock-history"></i> Riwayat Verifikasi & Koreksi</div>' +
    '        <div v-if="!bayarRevisiFor(it).length" class="text-xs text-slate-400">Belum ada riwayat.</div>' +
    '        <div v-for="rev in bayarRevisiFor(it)" :key="\'rev-\' + rev.id" class="border-t border-slate-100 py-2 first:border-0 first:pt-0 text-xs">' +
    '          <div class="flex flex-wrap items-center gap-1.5">' +
    '            <span class="font-semibold text-slate-700">{{ bayarModeLabel(rev.mode) }}</span>' +
    '            <span class="text-slate-400">revisi {{ rev.revision }}</span>' +
    '            <span class="text-slate-300">|</span>' +
    '            <span class="text-slate-500">{{ rev.actor || \'-\' }}</span>' +
    '            <span class="ml-auto text-slate-400">{{ rev.createdAt ? fmtTanggalWaktu(rev.createdAt) : \'\' }}</span>' +
    '          </div>' +
    '          <div v-if="rev.alasan" class="mt-1 text-slate-600">Alasan: {{ rev.alasan }}</div>' +
    '          <div v-if="rev.nominalBaru !== null && rev.nominalBaru !== rev.nominalLama" class="mt-1 text-slate-500">Nominal: {{ fmtRupiah(rev.nominalLama || 0) }} menjadi {{ fmtRupiah(rev.nominalBaru) }}</div>' +
    '        </div>' +
    '      </div>' +
    '    </div>' +
    '  </aside>' +
    '  <div v-if="stamp" class="pm-stamp-layer" aria-hidden="true">' +
    '    <div class="pm-stamp-wrap">' +
    '      <div class="pm-stamp-disc">' +
    '        <span class="pm-stamp-ripple"></span>' +
    '        <div class="pm-stamp"><span class="pm-stamp-ring"></span><div><div class="s1">VALID</div><div class="s2">TERVERIFIKASI</div><div class="s3">{{ todayLabel }}</div></div></div>' +
    '      </div>' +
    '      <div class="pm-stamp-caption">Terverifikasi oleh Admin</div>' +
    '    </div>' +
    '  </div>' +
    '</div>';

  function todayLabel() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  var PaymentInspector = {
    name: 'payment-inspector',
    props: {
      item: { type: Object, default: null },
      rpc: { type: Function, required: true },
      notify: { type: Function, default: function () {} },
      fetchItem: { type: Function, default: null }
    },
    emits: ['close', 'saved', 'bukti-enter', 'bukti-leave', 'bukti-close'],
    template: TEMPLATE,
    data: function () {
      return {
        fresh: null,
        revisions: [],
        mode: 'view',
        form: { nominal: '', tanggal: '', metode: '', kesesuaian: '', catatan: '' },
        koreksi: { mode: 'administratif', saving: false, alasan: '', tanggal: '', metode: '', catatan: '' },
        saving: false,
        stamp: false,
        animating: false,
        loading: false,
        loadError: '',
        todayLabel: todayLabel()
      };
    },
    computed: {
      it: function () {
        return this.fresh || this.item;
      },
      periksaKesesuaianInfo: function () {
        var it = this.it;
        var form = this.form || {};
        var tagihan = it ? Number(it.biaya) || 0 : 0;
        if (form.kesesuaian === 'gratis') {
          return { tagihan: tagihan, nominal: 0, selisih: tagihan, target: 'gratis', targetLabel: 'Gratis', cocok: true, teks: 'Biaya dibebaskan (Rp 0). Status pengajuan menjadi ACC dan surat final (email + PDF) dikirim ke mahasiswa dan Bagian.' };
        }
        var nominal = Number(form.nominal) || 0;
        var target = this.hitungKesesuaian(nominal, tagihan);
        var targetLabel = this.bayarKesesuaianLabel(target);
        var selisih = Math.abs(nominal - tagihan);
        var cocok = !!form.kesesuaian && form.kesesuaian === target;
        var teks;
        if (!nominal) {
          teks = 'Tagihan ' + this.fmtRupiah(tagihan) + '. Isi nominal diterima lalu pilih kesesuaian.';
        } else if (target === 'pas') {
          teks = 'Tagihan ' + this.fmtRupiah(tagihan) + ' · Diterima ' + this.fmtRupiah(nominal) + ' → Pas.';
        } else {
          teks = 'Tagihan ' + this.fmtRupiah(tagihan) + ' · Diterima ' + this.fmtRupiah(nominal) + ' → ' + targetLabel + ' ' + this.fmtRupiah(selisih) + '.';
        }
        if (nominal && !cocok) {
          teks += form.kesesuaian
            ? ' Pilihan Kesesuaian harus ' + targetLabel + '.'
            : ' Pilih kesesuaian ' + targetLabel + '.';
        }
        return { tagihan: tagihan, nominal: nominal, selisih: selisih, target: target, targetLabel: targetLabel, cocok: cocok, teks: teks };
      },
      periksaHelperClass: function () {
        var form = this.form || {};
        if (form.kesesuaian === 'gratis') return 'gratis';
        var info = this.periksaKesesuaianInfo;
        if (info.cocok) return 'pas';
        if (info.target === 'kurang') return 'kurang';
        if (info.target === 'lebih') return 'lebih';
        return 'bad';
      },
      periksaHelperIcon: function () {
        var cls = this.periksaHelperClass;
        if (cls === 'gratis') return 'bi-gift';
        if (cls === 'pas') return 'bi-check-circle';
        if (cls === 'bad') return 'bi-exclamation-circle';
        return 'bi-info-circle';
      }
    },
    watch: {
      item: function (v) {
        if (v) this.load();
      }
    },
    mounted: function () {
      this.initForm(this.it);
      this.load();
    },
    methods: {
      fmtRupiah: function (num) {
        return ac().formatRupiah ? ac().formatRupiah(num) : 'Rp ' + (Number(num) || 0);
      },
      fmtBiaya: function (num) {
        var n = Number(num) || 0;
        return n <= 0 ? 'Gratis' : this.fmtRupiah(n);
      },
      fmtTanggal: function (v) {
        return ac().formatTanggal ? ac().formatTanggal(v) : String(v || '-');
      },
      fmtTanggalWaktu: function (v) {
        return ac().formatTanggalWaktu ? ac().formatTanggalWaktu(v) : String(v || '-');
      },
      safeUrl: function (v) {
        return ac().safeUrl ? ac().safeUrl(v) : '#';
      },
      bayarLabel: function (status) {
        if (status === 'valid') return 'Valid';
        if (status === 'menunggu') return 'Menunggu Verifikasi';
        if (status === 'gratis') return 'Gratis';
        return 'Belum Bayar';
      },
      bayarBadgeCls: function (status) {
        if (status === 'valid') return 'pi-badge acc';
        if (status === 'menunggu') return 'pi-badge wait';
        if (status === 'gratis') return 'pi-badge free';
        return 'pi-badge cancel';
      },
      bayarKesesuaianLabel: function (value) {
        if (value === 'pas') return 'Pas';
        if (value === 'kurang') return 'Kurang';
        if (value === 'lebih') return 'Lebih';
        if (value === 'gratis') return 'Gratis';
        return '-';
      },
      bayarModeLabel: function (mode) {
        if (mode === 'administratif') return 'Koreksi administratif';
        if (mode === 'buka_kembali') return 'Buka kembali';
        if (mode === 'gratis') return 'Gratis';
        if (mode === 'batal_gratis') return 'Batalkan Gratis';
        return 'Verifikasi';
      },
      bayarToday: function () {
        var d = new Date();
        var p = function (n) { return (n < 10 ? '0' : '') + n; };
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      },
      hitungKesesuaian: function (nominal, tagihan) {
        var n = Number(nominal) || 0;
        var t = Number(tagihan) || 0;
        if (n === t) return 'pas';
        return n < t ? 'kurang' : 'lebih';
      },
      prefersReducedMotion: function () {
        return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
      },
      initForm: function (it) {
        if (!it) return;
        var nominal = it.statusPembayaran === 'valid' ? it.nominal : (it.nominal || it.biaya);
        this.form = {
          nominal: nominal ? String(nominal) : '',
          tanggal: it.tanggalBayar || this.bayarToday(),
          metode: it.metode || '',
          kesesuaian: it.statusPembayaran === 'gratis' ? 'gratis' : (it.kesesuaian || this.hitungKesesuaian(nominal, it.biaya) || 'pas'),
          catatan: it.catatanVerifikasi || ''
        };
        this.koreksi = {
          mode: it.statusPembayaran === 'gratis' ? 'batal_gratis' : 'administratif',
          saving: false, alasan: '',
          tanggal: it.tanggalBayar || this.bayarToday(),
          metode: it.metode || '',
          catatan: it.catatanVerifikasi || ''
        };
      },
      load: async function () {
        var it = this.it;
        if (!it || !it.id || !this.fetchItem) return;
        this.loading = true;
        this.loadError = '';
        try {
          var res = await this.fetchItem(it.id);
          if (res && res.item) {
            this.fresh = res.item;
            this.revisions = Array.isArray(res.pembayaranRevisi) ? res.pembayaranRevisi : [];
            if (this.mode === 'view') this.initForm(this.fresh);
          }
        } catch (e) {
          this.loadError = 'Gagal memuat data terbaru: ' + (e || 'Terjadi kesalahan.');
        } finally {
          this.loading = false;
        }
      },
      pilihKesesuaian: function (value) {
        this.form.kesesuaian = value;
        this.onKesesuaianChange();
      },
      onKesesuaianChange: function () {
        var it = this.it;
        if (!it) return;
        if (this.form.kesesuaian === 'gratis') {
          this.form.nominal = '0';
          return;
        }
        if (this.form.kesesuaian === 'pas') {
          var tagihan = Number(it.biaya) || 0;
          if (tagihan > 0) this.form.nominal = String(tagihan);
        }
      },
      periksaUploadLabel: function (it) {
        if (!it) return '-';
        if (it.waktuUploadBukti) return this.fmtTanggalWaktu(it.waktuUploadBukti);
        return it.linkBukti ? 'Tidak tercatat' : 'Belum ada unggahan';
      },
      periksaTimeline: function (it) {
        if (!it) return [];
        var steps = [
          { icon: 'bi-1-circle', label: 'Pendaftaran', value: it.tanggalDaftar ? this.fmtTanggalWaktu(it.tanggalDaftar) : 'Tidak tercatat' },
          { icon: 'bi-2-circle', label: 'Unggah bukti bayar', value: this.periksaUploadLabel(it) + (it.sumberUpload ? ' · ' + it.sumberUpload : '') },
          { icon: 'bi-3-circle', label: 'Verifikasi', value: it.verifiedAt ? this.fmtTanggalWaktu(it.verifiedAt) + (it.verifiedBy ? ' · ' + it.verifiedBy : '') : 'Belum diverifikasi' }
        ];
        var rev = this.bayarRevisiFor(it)[0];
        if (rev) {
          steps.push({ icon: 'bi-4-circle', label: 'Koreksi terakhir', value: this.bayarModeLabel(rev.mode) + ' · ' + (rev.actor || 'Admin') + (rev.createdAt ? ' · ' + this.fmtTanggalWaktu(rev.createdAt) : '') });
        }
        return steps;
      },
      bayarRevisiFor: function (it) {
        if (!it) return [];
        return this.revisions
          .filter(function (r) { return r.idPengajuan === it.id; })
          .slice()
          .sort(function (a, b) { return Number(b.revision) - Number(a.revision); });
      },
      openKoreksi: function () {
        var it = this.it;
        if (!it) return;
        this.koreksi = {
          mode: it.statusPembayaran === 'gratis' ? 'batal_gratis' : 'administratif',
          saving: false, alasan: '',
          tanggal: it.tanggalBayar || this.bayarToday(),
          metode: it.metode || '',
          catatan: it.catatanVerifikasi || ''
        };
        this.mode = 'koreksi';
      },
      close: function () {
        if (this.animating) return;
        this.$emit('close');
      },
      submitValid: async function () {
        var it = this.it;
        if (!it) return;
        if (this.form.kesesuaian === 'gratis') {
          this.saving = true;
          try {
            var g = await this.rpc('gratiskanPembayaran', {
              idPengajuan: it.id,
              catatan: this.form.catatan,
              expectedRevision: it.revision
            });
            if (!g || !g.success) {
              this.notify((g && g.message) || 'Gagal menetapkan gratis.', false);
              return;
            }
            this.notify(g.message || 'Pengajuan ditandai gratis.', !g.notification || g.notification.ok);
            this.$emit('saved', { id: it.id });
            await this.load();
            this.mode = 'view';
          } catch (e) {
            this.notify('Gagal: ' + (e || 'Terjadi kesalahan.'), false);
          } finally {
            this.saving = false;
          }
          return;
        }
        if (!it.linkBukti) {
          this.notify('Belum ada bukti bayar untuk diverifikasi.', false);
          return;
        }
        var nominal = Number(this.form.nominal);
        if (!(nominal > 0)) {
          this.notify('Nominal diterima harus lebih dari nol.', false);
          return;
        }
        var info = this.periksaKesesuaianInfo;
        if (!this.form.kesesuaian) {
          this.notify('Kesesuaian wajib dipilih.', false);
          return;
        }
        if (!info.cocok) {
          this.notify(info.teks, false);
          return;
        }
        if (!this.form.tanggal) {
          this.notify('Tanggal bayar wajib diisi.', false);
          return;
        }
        this.saving = true;
        try {
          var res = await this.rpc('verifyPembayaran', {
            idPengajuan: it.id,
            nominal: nominal,
            tanggal: this.form.tanggal,
            metode: this.form.metode,
            kesesuaian: this.form.kesesuaian,
            catatan: this.form.catatan,
            expectedRevision: it.revision
          });
          if (!res || !res.success) {
            this.notify((res && res.message) || 'Gagal memvalidasi pembayaran.', false);
            return;
          }
          this.notify(res.message || 'Pembayaran divalidasi.', !res.notification || res.notification.ok);
          this.$emit('saved', { id: it.id });
          await this.load();
          this.mode = 'view';
          if (!this.prefersReducedMotion()) {
            this.animating = true;
            this.stamp = true;
            try {
              await new Promise(function (resolve) { setTimeout(resolve, 1150); });
            } finally {
              this.stamp = false;
              this.animating = false;
            }
          }
        } catch (e) {
          this.notify('Gagal: ' + (e || 'Terjadi kesalahan.'), false);
        } finally {
          this.saving = false;
        }
      },
      submitKoreksi: async function () {
        var it = this.it;
        if (!it) return;
        var alasan = String(this.koreksi.alasan || '').trim();
        if (alasan.length < 5) {
          this.notify('Alasan koreksi wajib diisi minimal 5 karakter.', false);
          return;
        }
        var payload = {
          idPengajuan: it.id,
          mode: it.statusPembayaran === 'gratis' ? 'batal_gratis' : this.koreksi.mode,
          alasan: alasan,
          expectedRevision: it.revision
        };
        if (this.koreksi.mode === 'administratif') {
          payload.tanggal = this.koreksi.tanggal;
          payload.metode = this.koreksi.metode;
          payload.catatan = this.koreksi.catatan;
        }
        this.koreksi.saving = true;
        try {
          var res = await this.rpc('correctPembayaran', payload);
          if (!res || !res.success) {
            this.notify((res && res.message) || 'Gagal menyimpan koreksi.', false);
            return;
          }
          this.notify(res.message || 'Koreksi disimpan.', true);
          this.$emit('saved', { id: it.id });
          await this.load();
          this.mode = 'view';
          this.koreksi.alasan = '';
        } catch (e) {
          this.notify('Gagal: ' + (e || 'Terjadi kesalahan.'), false);
        } finally {
          this.koreksi.saving = false;
        }
      }
    }
  };

  root.PaymentInspector = PaymentInspector;
})(typeof window !== 'undefined' ? window : this);
