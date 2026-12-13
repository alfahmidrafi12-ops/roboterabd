interface VercelReq {
  method?: string;
}

interface VercelRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => { json: (body: unknown) => void };
}

export default function handler(_req: VercelReq, res: VercelRes): void {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ ok: true, mode: 'serverless' });
}
