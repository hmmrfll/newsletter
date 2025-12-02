import express, { Request, Response } from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import path from 'path';
import config from './config';
import Logger from '../internal/shared/logger/logger';
import TelegramService from '../internal/gateways/telegram';
import DatabaseManager from './db';

import AuthMiddleware from '../internal/shared/middleware/auth';

const logger = new Logger();

async function startApplication(): Promise<void> {
	try {
		config.validate();
		logger.info('Configuration validated successfully');

		const db = new DatabaseManager(config, logger);
		await db.init();

		const authMiddleware = new AuthMiddleware(config, logger);

		let telegramService: TelegramService | null = null;
		if (config.telegram.botToken) {
			telegramService = new TelegramService(config.telegram, db, logger);
			await telegramService.init();
		} else {
			logger.warn('Telegram configuration not provided; Telegram features disabled');
		}

		const app = express();

		app.set('trust proxy', 1);

		app.use(
			cors({
				origin: true,
				credentials: true,
				methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
				allowedHeaders: ['Content-Type', 'Authorization'],
			}),
		);

		app.use(express.json());
		app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

		const limiter = rateLimit({
			windowMs: 15 * 60 * 1000,
			max: 1000,
		});
		app.use(limiter);

		app.get('/health', async (_req: Request, res: Response) => {
			const dbStatus = await db.testConnection();
			res.json({
				status: dbStatus ? 'OK' : 'ERROR',
				database: dbStatus ? 'connected' : 'disconnected',
				timestamp: new Date().toISOString(),
			});
		});

		const allRoutes: any[] = [];

		if (telegramService) {
			app.post('/webhook/telegram', (req: Request, res: Response) => {
				telegramService?.processUpdate(req.body);
				res.sendStatus(200);
			});
		}

		const server = app.listen(config.server.port, config.server.host, () => {
			logger.info(`Server running on ${config.server.host}:${config.server.port}`);
		});

		const shutdown = (): void => {
			logger.info('Shutdown signal received, shutting down gracefully');
			server.close(() => {
				telegramService?.stop();
				process.exit(0);
			});
		};

		process.on('SIGTERM', shutdown);
		process.on('SIGINT', shutdown);
	} catch (error) {
		logger.error('Failed to start application', error);
		process.exit(1);
	}
}

void startApplication();
