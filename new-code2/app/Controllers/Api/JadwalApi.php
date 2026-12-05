<?php

namespace App\Controllers\Api;

use App\Libraries\AuthService;
use App\Libraries\JadwalService;

class JadwalApi extends BaseApi
{
    public function index()
    {
        $this->requireBagian();
        $session          = $this->sessionBagian();
        $filter           = $this->request->getGet() ?? [];
        $filter['bagian'] = $this->bagianLabel($session);

        return $this->respondOk((new JadwalService())->list($filter));
    }

    public function store()
    {
        $this->requireBagian();
        $session           = $this->sessionBagian();
        $payload           = $this->request->getJSON(true) ?? [];
        $payload['bagian'] = $this->bagianLabel($session);

        return $this->respondService((new JadwalService())->create($payload, $session));
    }

    public function update(string $id)
    {
        $this->requireBagian();
        $session           = $this->sessionBagian();
        $payload           = $this->request->getJSON(true) ?? [];
        $payload['bagian'] = $this->bagianLabel($session);

        return $this->respondService((new JadwalService())->update($id, $payload, $session));
    }

    public function cancel(string $id)
    {
        $this->requireBagian();

        return $this->respondService((new JadwalService())->cancel($id, $this->sessionBagian()));
    }

    private function respondService(array $result)
    {
        if (! empty($result['ok'])) {
            return $this->respondOk($result['data'] ?? []);
        }
        $code = (int) ($result['code'] ?? 400);
        if ($code === 422) {
            return $this->respondValidation($result['errors'] ?? ['jadwal' => $result['message'] ?? 'Validasi gagal.']);
        }

        return $this->respondErr((string) ($result['message'] ?? 'Gagal memproses jadwal.'), $code);
    }

    private function sessionBagian(): array
    {
        return (new AuthService())->sessionBagian() ?? [];
    }

    private function bagianLabel(array $session): string
    {
        $sub = trim((string) ($session['subBagian'] ?? ''));

        return $sub !== '' ? $sub : trim((string) ($session['kategori'] ?? ''));
    }
}
