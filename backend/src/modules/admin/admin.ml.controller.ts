import type { RequestHandler } from 'express';
import * as mlService from './admin.ml.service';

export const getMlStatus: RequestHandler = async (_req, res) => {
  const data = await mlService.getMlModelStatus();
  res.json({ success: true, data });
};

export const triggerMlRetrain: RequestHandler = async (_req, res) => {
  const data = await mlService.retrainMlModels();
  res.json({ success: true, data });
};

export const putMlPolicy: RequestHandler = async (req, res) => {
  const weights = await mlService.updateMlPolicy(req.body ?? {});
  res.json({ success: true, data: { weights } });
};
