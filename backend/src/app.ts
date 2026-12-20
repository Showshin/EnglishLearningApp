import { existsSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import express from 'express';
import cors from 'cors';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { requestId } from './middleware/request-id';
import { requestLogger } from './middleware/request-logger';
import { securityHeaders } from './middleware/security-headers';
import { authRouter } from './modules/auth/auth.routes';
import { badgesRouter } from './modules/badges/badges.routes';
import { learningRouter } from './modules/learning/learning.routes';
import { stageTestsRouter } from './modules/stage-tests/stage-tests.routes';
import { rankingRouter } from './modules/ranking/ranking.routes';
import { aiRouter } from './modules/ai/ai.routes';
import { speechRouter } from './modules/speech/speech.routes';
import { translationRouter } from './modules/translations/translations.routes';
import { videoRouter } from './modules/video/video.routes';
import { battleRouter } from './modules/battle/battle.routes';
import { gamificationRouter } from './modules/gamification/gamification.routes';
import { adminRouter } from './modules/admin/admin.routes';
import { buddyRouter } from './modules/buddy/buddy.routes';
import { remindersRouter } from './modules/reminders/reminders.routes';
import { analyticsRouter } from './modules/analytics/analytics.routes';
import { placementRouter } from './modules/placement/placement.routes';
import { healthRouter } from './routes/health';

function isSameOrigin(origin: string, hostHeader: string | string[] | undefined): boolean {
	const rawHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
	const host = rawHost?.split(',')[0]?.trim().toLowerCase();
	if (!host) return false;
	try {
		return new URL(origin).host.toLowerCase() === host;
	} catch {
		return false;
	}
}

export const app = express();
app.set('trust proxy', 1);

app.use(requestId);
app.use(securityHeaders);
app.use(requestLogger);

app.use(cors((req, callback) => {
	const origin = req.headers.origin;
	const hostHeader = req.headers['x-forwarded-host'] ?? req.headers.host;
	if (
		!origin ||
		env.corsOrigins.includes(origin) ||
		isSameOrigin(origin, hostHeader) ||
		process.env.NODE_ENV !== 'production'
	) {
		callback(null, {
			origin: true,
			allowedHeaders: ['Content-Type', 'Authorization'],
			methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
		});
	} else {
		callback(new Error('Origin not allowed.'));
	}
}));
app.use(express.json({ limit: '1mb' }));
app.use('/media', express.static(resolve(__dirname, '..', 'public')));
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/ranking', rankingRouter);
app.use('/api/badges', badgesRouter);
app.use('/api/ai', aiRouter);
app.use('/api/speech', speechRouter);
app.use('/api', translationRouter);
app.use('/api', videoRouter);
app.use('/api', battleRouter);
app.use('/api', gamificationRouter);
app.use('/api/buddy', buddyRouter);
app.use('/api', remindersRouter);
app.use('/api', analyticsRouter);
app.use('/api/placement', placementRouter);
app.use('/api/admin', adminRouter);
app.use('/api', stageTestsRouter);
app.use('/api', learningRouter);

const webIndexHtml = resolve(env.webDistDir, 'index.html');
if (existsSync(webIndexHtml)) {
	app.use(
		'/assets',
		express.static(resolve(env.webDistDir, 'assets'), {
			maxAge: '1y',
			immutable: true,
		}),
	);
	app.use(express.static(env.webDistDir));
	app.get(/^(?!\/(?:api|media|socket\.io)(?:\/|$)).*/, (req, res, next) => {
		if (extname(req.path) !== '' || !req.accepts('html')) {
			next();
			return;
		}
		res.sendFile(webIndexHtml);
	});
}

app.use(notFoundHandler);
app.use(errorHandler);