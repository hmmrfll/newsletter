import TelegramBot from 'node-telegram-bot-api';
import path from 'path';
import StartHandler from './handlers/StartHandler';
import NewsletterHandler from './handlers/NewsletterHandler';
import type { TelegramConfig } from '../../../cmd/config';
import type DatabaseManager from '../../../cmd/db';
import type Logger from '../../shared/logger/logger';

export default class TelegramService {
	private readonly config: TelegramConfig;
	private readonly logger: Logger;
	private bot: TelegramBot | null;
	private readonly db: DatabaseManager;
	private startHandler: StartHandler | null;
	private newsletterHandler: NewsletterHandler | null;

	constructor(telegramConfig: TelegramConfig, databaseManager: DatabaseManager, logger: Logger) {
		this.config = telegramConfig;
		this.logger = logger;
		this.bot = null;
		this.db = databaseManager;
		this.startHandler = null;
		this.newsletterHandler = null;
	}

	async init(): Promise<void> {
		if (!this.config?.botToken) {
			this.logger.warn('Telegram bot token is not configured; skipping Telegram initialization');
			return;
		}

		try {
			this.bot = new TelegramBot(this.config.botToken, {
				polling: true,
			});

			this.startHandler = new StartHandler(this.bot, this.config, this.logger, this.db);
			this.newsletterHandler = new NewsletterHandler(this.bot, this.config, this.logger, this.db);

			this.setupHandlers();
			this.logger.info('Telegram bot initialized successfully');
		} catch (error) {
			this.logger.error('Failed to initialize Telegram bot', error);
			throw error;
		}
	}

	private setupHandlers(): void {
		if (!this.bot || !this.startHandler || !this.newsletterHandler) {
			this.logger.error('Telegram bot handlers cannot be setup before initialization');
			return;
		}

		this.bot.onText(/\/start/, (msg) => this.startHandler?.handle(msg));
		this.bot.onText(/\/newsletter/, (msg) => this.newsletterHandler?.handle(msg));

		this.bot.on('message', (msg) => {
			if (msg.text?.startsWith('/')) {
				return;
			}
			const chatId = msg.chat?.id;
			if (chatId) {
				if (this.newsletterHandler?.hasActiveState(chatId) || this.newsletterHandler?.isWaitingForPhoto(chatId)) {
					this.newsletterHandler.handle(msg);
				}
			}
		});

		this.bot.on('callback_query', (query) => {
			this.newsletterHandler?.handleCallbackQuery(query);
		});

		this.bot.on('error', (error) => {
			this.logger.error('Telegram bot error', error);
		});
	}

	processUpdate(update: TelegramBot.Update): void {
		if (this.bot) {
			this.bot.processUpdate(update);
		}
	}

	stop(): void {
		if (this.bot) {
			this.bot.stopPolling();
			this.logger.info('Telegram bot stopped');
		}
	}
}
