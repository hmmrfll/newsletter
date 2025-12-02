import { isValid } from '@telegram-apps/init-data-node';
import { Request, Response, NextFunction } from 'express';
import type { Config } from '../../../cmd/config';
import Logger from '../logger/logger';

export interface TelegramUser {
	userId: number;
	firstName: string;
	lastName: string;
	username: string;
	languageCode: string;
	photoUrl: string;
}

declare module 'express-serve-static-core' {
	interface Request {
		telegramUser?: TelegramUser;
	}
}

export default class AuthMiddleware {
	private readonly config: Config;
	private readonly logger: Logger;

	constructor(config: Config, logger: Logger) {
		this.config = config;
		this.logger = logger;
	}

	validateTelegramAuth() {
		return (req: Request, res: Response, next: NextFunction): Response | void => {
			try {
				const authHeader = req.headers['authorization'];

				if (!authHeader) {
					return res.status(401).json({ error: 'Authorization header is missing' });
				}

				const initData = authHeader.replace('Bearer ', '');
				const botToken = this.config.telegram.botToken;

				if (!botToken || !isValid(initData, botToken)) {
					return res.status(401).json({ error: 'Invalid telegram authentication' });
				}

				const userData = this.parseInitData(initData);
				req.telegramUser = userData;

				next();
			} catch (error: unknown) {
				if (this.isExpiredError(error)) {
					return res.status(401).json({
						error: 'Authorization token has expired. Please reauthorize to continue.',
					});
				}

				this.logger.error('Auth middleware error', error);
				return res.status(401).json({ error: 'Invalid token' });
			}
		};
	}

	private parseInitData(initData: string): TelegramUser {
		try {
			const params = Object.fromEntries(new URLSearchParams(initData));

			if (!params.user) {
				throw new Error('User data is missing in initData');
			}

			const decoded = decodeURIComponent(params.user);
			const user = JSON.parse(decoded) as {
				id: number;
				first_name?: string;
				last_name?: string;
				username?: string;
				language_code?: string;
				photo_url?: string;
			};

			return {
				userId: user.id,
				firstName: user.first_name ?? '',
				lastName: user.last_name ?? '',
				username: user.username ?? '',
				languageCode: user.language_code ?? '',
				photoUrl: user.photo_url ?? '',
			};
		} catch (error) {
			throw new Error('Failed to parse init data');
		}
	}

	getUserIdFromInitData(initData: string): number | null {
		try {
			const userData = this.parseInitData(initData);
			return userData.userId;
		} catch {
			return null;
		}
	}

	private isExpiredError(error: unknown): boolean {
		if (error && typeof error === 'object' && 'type' in error && (error as { type?: string }).type === 'ERR_EXPIRED') {
			return true;
		}

		return false;
	}
}
