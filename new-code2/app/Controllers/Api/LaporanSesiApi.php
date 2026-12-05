<?php

namespace App\Controllers\Api;

use App\Libraries\BaRepairService;
use App\Libraries\BaSesiService;

class LaporanSesiApi extends BaseApi
{
    public function setSesi(string $id)
    {
        $this->requireAdmin();
        $payload = $this->request->getJSON(true) ?? [];

        return $this->respondService((new BaSesiService())->setSessions($id, $payload['jadwalIds'] ?? []));
    }

    public function setDosen(string $id)
    {
        $this->requireAdmin();
        $payload = $this->request->getJSON(true) ?? [];

        return $this->respondService((new BaSesiService())->setDosen($id, $payload['sessions'] ?? []));
    }

    public function setPeserta(string $id)
    {
        $this->requireAdmin();
        $payload = $this->request->getJSON(true) ?? [];

        return $this->respondService((new BaSesiService())->setPeserta($id, $payload['sessions'] ?? []));
    }

    public function lengkapi(string $id)
    {
        $this->requireAdmin();
        $payload = $this->request->getJSON(true) ?? [];

        return $this->respondService((new BaSesiService())->lengkapi($id, $payload));
    }

    public function perbaikan()
    {
        $this->requireAdmin();

        return $this->respondOk((new BaRepairService())->findings($this->request->getGet() ?? []));
    }

    public function apply()
    {
        $this->requireAdmin();

        return $this->respondService((new BaRepairService())->apply($this->request->getJSON(true) ?? [], []));
    }

    public function buatJadwal()
    {
        $this->requireAdmin();
        $payload = $this->request->getJSON(true) ?? [];

        return $this->respondService((new BaRepairService())->createJadwalFromBa((string) ($payload['baId'] ?? ''), $payload, []));
    }

    private function respondService(array $result)
    {
        if (! empty($result['ok'])) {
            return $this->respondOk($result['data'] ?? []);
        }
        $code = (int) ($result['code'] ?? 400);
        if ($code === 422) {
            return $this->respondValidation($result['errors'] ?? ['ba' => $result['message'] ?? 'Validasi gagal.']);
        }

        return $this->respondErr((string) ($result['message'] ?? 'Gagal memproses BA.'), $code);
    }
}
