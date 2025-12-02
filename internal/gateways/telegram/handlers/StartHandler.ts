import TelegramBot from 'node-telegram-bot-api';
import type { TelegramConfig } from '../../../../cmd/config';
import type DatabaseManager from '../../../../cmd/db';
import type Logger from '../../../shared/logger/logger';

export default class StartHandler {
	private readonly bot: TelegramBot;
	private readonly config: TelegramConfig;
	private readonly logger: Logger;
	private readonly db: DatabaseManager;

	constructor(bot: TelegramBot, config: TelegramConfig, logger: Logger, db: DatabaseManager) {
		this.bot = bot;
		this.config = config;
		this.logger = logger;
		this.db = db;
	}

	// TODO: implement concrete start command handling logic
	handle(message: TelegramBot.Message): void {
		this.logger.debug('Received /start command', { chatId: message.chat?.id });

		if (!message.chat?.id) {
			this.logger.warn('Received /start command without chat id');
			return;
		}

		const welcomeText =
			'Спасибо за запуск бота. Обработчик /start ещё не реализован, свяжитесь с администратором для подробностей.';

		this.bot
			.sendMessage(message.chat.id, welcomeText)
			.catch((error) => this.logger.error('Failed to send /start response', error));
	}
}
