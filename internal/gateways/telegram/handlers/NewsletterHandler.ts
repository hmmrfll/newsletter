import TelegramBot from 'node-telegram-bot-api';
import type { TelegramConfig } from '../../../../cmd/config';
import type DatabaseManager from '../../../../cmd/db';
import type Logger from '../../../shared/logger/logger';
import CSVParser, { type CSVUser } from '../utils/csvParser';
import path from 'path';
import fs from 'fs';
import { toHTML } from '@telegraf/entity';

interface NewsletterState {
	message?: string;
	messageEntities?: TelegramBot.MessageEntity[];
	buttonText?: string;
	buttonUrl?: string;
	photoFileId?: string;
	photoUrl?: string;
	parseMode?: 'Markdown' | 'MarkdownV2' | 'HTML';
	userCount?: number;
	users?: CSVUser[];
	testMode?: boolean;
	waitingForInput?: boolean;
	waitingForPhoto?: boolean;
}

export default class NewsletterHandler {
	private readonly bot: TelegramBot;
	private readonly config: TelegramConfig;
	private readonly logger: Logger;
	private readonly db: DatabaseManager;
	private readonly states: Map<number, NewsletterState> = new Map();
	private readonly csvFilePath: string;
	private readonly rateLimitDelay: number = 1000 / 29;

	private testUserIds: number[];

	constructor(bot: TelegramBot, config: TelegramConfig, logger: Logger, db: DatabaseManager) {
		this.bot = bot;
		this.config = config;
		this.logger = logger;
		this.db = db;
		this.csvFilePath = path.join(process.cwd(), 'uploads', 'report_147725_part1.csv');
		this.testUserIds = this.parseTestUserIds();
	}

	private parseTestUserIds(): number[] {
		const envIds = process.env.TEST_USER_IDS;

		if (!envIds) {
			return [
				938460355,
				784230707,
				494274334,
			];
		}

		if (envIds.toLowerCase() === 'true') {
			return this.loadIdsFromFile();
		}

		try {
			let idsString = envIds.trim();

			if (idsString.startsWith('[') && idsString.endsWith(']')) {
				idsString = idsString.slice(1, -1);
			}

			const ids = idsString
				.split(',')
				.map((id) => id.trim())
				.filter((id) => id !== '')
				.map((id) => Number(id))
				.filter((id) => !isNaN(id) && id > 0);

			if (ids.length > 0) {
				return ids;
			}
		} catch (error) {
			this.logger.warn('Failed to parse TEST_USER_IDS, using default values', { error });
		}


		return [
			938460355,
			784230707,
			494274334,
		];
	}

	/**
	 * Загружает ID из файла tg_ids.txt
	 */
	private loadIdsFromFile(): number[] {
		const filePath = path.join(process.cwd(), 'uploads', 'tg_ids.txt');

		try {
			if (!fs.existsSync(filePath)) {
				this.logger.warn(`File ${filePath} not found, using default test IDs`);
				return [
					938460355,
					784230707,
					494274334,
				];
			}

			const fileContent = fs.readFileSync(filePath, 'utf-8').trim();

			let content = fileContent.trim();
			if (content.startsWith('[')) {
				content = content.slice(1);
			}
			if (content.endsWith(']')) {
				content = content.slice(0, -1);
			}

			const ids = content
				.split(/[,\n]/)
				.map((id) => id.trim())
				.filter((id) => id !== '')
				.map((id) => Number(id))
				.filter((id) => !isNaN(id) && id > 0);

			if (ids.length === 0) {
				this.logger.warn('No valid IDs found in file, using default test IDs');
				return [
					938460355,
					784230707,
					494274334,
				];
			}

			this.logger.info(`Loaded ${ids.length} test user IDs from file`);
			return ids;
		} catch (error) {
			this.logger.error('Failed to load IDs from file', { error });
			return [
				938460355,
				784230707,
				494274334,
			];
		}
	}

	/**
	 * Получить список тестовых ID
	 */
	getTestUserIds(): number[] {
		return [...this.testUserIds];
	}

	/**
	 * Установить список тестовых ID (для динамического изменения)
	 */
	setTestUserIds(ids: number[]): void {
		this.testUserIds = [...ids];
	}

	/**
	 * Проверяет, ожидает ли handler ввод от пользователя
	 */
	hasActiveState(chatId: number): boolean {
		const state = this.states.get(chatId);
		return state !== undefined && state.waitingForInput === true;
	}

	/**
	 * Проверяет, ожидает ли handler фото от пользователя
	 */
	isWaitingForPhoto(chatId: number): boolean {
		const state = this.states.get(chatId);
		return state !== undefined && state.waitingForPhoto === true;
	}

	handle(message: TelegramBot.Message): void {
		if (!message.chat?.id) {
			this.logger.warn('Received /newsletter command without chat id');
			return;
		}

		const chatId = message.chat.id;
		const state = this.states.get(chatId);

		if (message.text === '/newsletter') {
			this.startNewsletter(chatId);
			return;
		}

		if (!state) {
			return;
		}

		if (state.waitingForPhoto) {
			this.handlePhotoInput(chatId, message);
			return;
		}

		if (!state.waitingForInput) {
			return;
		}

		if (state.testMode) {
			this.handleTestIdInput(chatId, message.text || '');
		} else if (state.message === undefined) {
			this.handleMessageInput(chatId, message.text || message.caption || '', message.entities || message.caption_entities || []);
		} else if (state.buttonText === undefined && state.buttonUrl === undefined) {
			this.handleButtonTextInput(chatId, message.text || '');
		} else if (state.buttonText && state.buttonUrl === undefined) {
			this.handleButtonUrlInput(chatId, message.text || '');
		}
	}

	handleCallbackQuery(query: TelegramBot.CallbackQuery): void {
		if (!query.message || !query.data) {
			return;
		}

		const chatId = query.message.chat.id;
		const state = this.states.get(chatId);

		if (!state) {
			return;
		}

		this.bot.answerCallbackQuery(query.id).catch((err) => {
			this.logger.error('Failed to answer callback query', err);
		});

		if (query.data === 'newsletter_preview_confirm') {
			this.showSendOptions(chatId);
		} else if (query.data === 'newsletter_test') {
			this.requestTestId(chatId);
		} else if (query.data === 'newsletter_send_all') {
			this.startSending(chatId);
		} else if (query.data === 'newsletter_cancel') {
			this.cancelNewsletter(chatId);
		}
	}

	private startNewsletter(chatId: number): void {
		try {
			const envIds = process.env.TEST_USER_IDS;
			let users: CSVUser[] = [];
			let userCount = 0;

			if (envIds?.toLowerCase() === 'true') {
				const ids = this.loadIdsFromFile();
				users = ids.map((id) => ({ tgId: String(id) }));
				userCount = users.length;
			}
			else if (envIds && envIds.toLowerCase() !== 'true') {
				try {
					let idsString = envIds.trim();
					if (idsString.startsWith('[') && idsString.endsWith(']')) {
						idsString = idsString.slice(1, -1);
					}
					const ids = idsString
						.split(',')
						.map((id) => id.trim())
						.filter((id) => id !== '')
						.map((id) => Number(id))
						.filter((id) => !isNaN(id) && id > 0);

					if (ids.length > 0) {
						users = ids.map((id) => ({ tgId: String(id) }));
						userCount = users.length;
					} else {
						throw new Error('No valid IDs found in TEST_USER_IDS');
					}
				} catch (error) {
					this.logger.warn('Failed to parse TEST_USER_IDS, falling back to CSV', { error });
					userCount = CSVParser.countUsers(this.csvFilePath);
					users = CSVParser.parseUsersFromCSV(this.csvFilePath);
				}
			}
			else {
				userCount = CSVParser.countUsers(this.csvFilePath);
				users = CSVParser.parseUsersFromCSV(this.csvFilePath);
			}

			this.states.set(chatId, {
				userCount,
				users,
				waitingForInput: true,
			});

			this.bot
				.sendMessage(
					chatId,
					`📊 Найдено пользователей для рассылки: ${userCount}\n\n` +
						`Теперь введите текст сообщения, которое будет разослано:`,
				)
				.catch((error) => this.logger.error('Failed to send newsletter start message', error));
		} catch (error) {
			this.logger.error('Failed to load users for newsletter', error);
			this.bot
				.sendMessage(
					chatId,
					'❌ Ошибка при загрузке списка пользователей. Проверьте настройки TEST_USER_IDS или путь к CSV файлу.',
				)
				.catch((err) => this.logger.error('Failed to send error message', err));
		}
	}

	private handleMessageInput(chatId: number, text: string, entities?: TelegramBot.MessageEntity[]): void {
		if (!text || text.trim() === '') {
			this.bot
				.sendMessage(chatId, 'Пожалуйста, введите текст сообщения:')
				.catch((error) => this.logger.error('Failed to send message', error));
			return;
		}

		const state = this.states.get(chatId);
		if (!state) {
			return;
		}

		let formattedText = text;
		if (entities && entities.length > 0) {
			try {
				formattedText = toHTML({ text, entities } as any);
			} catch (error) {
				this.logger.warn('Failed to convert entities to HTML, using plain text', { error });
				formattedText = text;
			}
		}

		state.message = formattedText;
		state.messageEntities = entities;
		state.parseMode = 'HTML';
		state.waitingForInput = true;
		this.states.set(chatId, state);

		this.bot
			.sendMessage(chatId, 'Теперь введите текст для inline кнопки (или отправьте "нет" если кнопка не нужна):')
			.catch((error) => this.logger.error('Failed to send message', error));
	}

	private handleButtonTextInput(chatId: number, text: string): void {
		const state = this.states.get(chatId);
		if (!state) {
			return;
		}

		if (text.toLowerCase() === 'нет' || text.trim() === '') {
			state.buttonText = undefined;
			state.buttonUrl = undefined;
			state.waitingForInput = true;
			this.states.set(chatId, state);

			state.waitingForPhoto = true;
			state.waitingForInput = false;
			this.states.set(chatId, state);

			this.bot
				.sendMessage(
					chatId,
					'Отправьте фото для сообщения (или отправьте "пропустить" если фото не нужно):\n\n' +
						'Можно отправить:\n' +
						'• Фото как файл\n' +
						'• file_id фото из Telegram\n' +
						'• URL изображения',
				)
				.catch((error) => this.logger.error('Failed to send message', error));
		} else {
			state.buttonText = text;
			state.waitingForInput = true;
			this.states.set(chatId, state);
			this.bot
				.sendMessage(chatId, 'Теперь введите URL для кнопки:')
				.catch((error) => this.logger.error('Failed to send message', error));
		}
	}

	private handlePhotoInput(chatId: number, message: TelegramBot.Message): void {
		const state = this.states.get(chatId);
		if (!state || !state.waitingForPhoto) {
			return;
		}

		const text = message.text?.trim() || '';

		if (text.toLowerCase() === 'пропустить' || text.toLowerCase() === 'skip' || text.toLowerCase() === 'нет') {
			state.photoFileId = undefined;
			state.photoUrl = undefined;
			state.waitingForPhoto = false;
			state.waitingForInput = false;
			state.parseMode = 'HTML';
			this.states.set(chatId, state);

			this.showPreview(chatId);
			return;
		}

		if (message.photo && message.photo.length > 0) {
			const largestPhoto = message.photo[message.photo.length - 1];
			state.photoFileId = largestPhoto.file_id;
			state.photoUrl = undefined;
			state.waitingForPhoto = false;
			state.waitingForInput = false;
			this.states.set(chatId, state);

			state.parseMode = 'HTML';
			this.states.set(chatId, state);

			this.bot
				.sendMessage(chatId, `✅ Фото получено!`)
				.then(() => this.showPreview(chatId))
				.catch((error) => this.logger.error('Failed to send confirmation', error));
			return;
		}

		if (text.startsWith('http://') || text.startsWith('https://')) {
			state.photoUrl = text;
			state.photoFileId = undefined;
			state.waitingForPhoto = false;
			state.waitingForInput = false;
			this.states.set(chatId, state);

			state.parseMode = 'HTML';
			this.states.set(chatId, state);

			this.bot
				.sendMessage(chatId, `✅ URL фото получен!`)
				.then(() => this.showPreview(chatId))
				.catch((error) => this.logger.error('Failed to send confirmation', error));
			return;
		}

		if (text.length > 10 && /^[A-Za-z0-9_-]+$/.test(text)) {
			state.photoFileId = text;
			state.photoUrl = undefined;
			state.waitingForPhoto = false;
			state.waitingForInput = false;
			this.states.set(chatId, state);

			state.parseMode = 'HTML';
			this.states.set(chatId, state);

			this.bot
				.sendMessage(chatId, `✅ file_id получен!`)
				.then(() => this.showPreview(chatId))
				.catch((error) => this.logger.error('Failed to send confirmation', error));
			return;
		}

		this.bot
			.sendMessage(
				chatId,
				'❌ Не удалось распознать фото. Отправьте:\n' +
					'• Фото как файл\n' +
					'• file_id фото (строка с буквами и цифрами)\n' +
					'• URL изображения (http://... или https://...)\n' +
					'• Или отправьте "пропустить"',
			)
			.catch((error) => this.logger.error('Failed to send error message', error));
	}


	private handleButtonUrlInput(chatId: number, text: string): void {
		const state = this.states.get(chatId);
		if (!state) {
			return;
		}

		state.buttonUrl = text;
		state.waitingForPhoto = true;
		state.waitingForInput = false;
		this.states.set(chatId, state);

		this.bot
			.sendMessage(
				chatId,
				'Отправьте фото для сообщения (или отправьте "пропустить" если фото не нужно):\n\n' +
					'Можно отправить:\n' +
					'• Фото как файл\n' +
					'• file_id фото из Telegram\n' +
					'• URL изображения',
			)
			.catch((error) => this.logger.error('Failed to send message', error));
	}

	private showPreview(chatId: number): void {
		const state = this.states.get(chatId);
		if (!state || !state.message) {
			return;
		}

		const keyboard: TelegramBot.InlineKeyboardButton[][] = [];
		if (state.buttonText && state.buttonUrl) {
			keyboard.push([
				{
					text: state.buttonText,
					url: state.buttonUrl,
				},
			]);
		}

		const sendOptions: TelegramBot.SendMessageOptions | TelegramBot.SendPhotoOptions = {
			...(state.parseMode ? { parse_mode: state.parseMode } : {}),
			...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
		};

		const sendPreview = async () => {
			try {
				if (state.photoFileId || state.photoUrl) {
					if (state.photoFileId) {
						try {
							await this.bot.sendPhoto(chatId, state.photoFileId, {
								caption: state.message,
								...(state.parseMode ? { parse_mode: state.parseMode } : {}),
								...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
							});
						} catch (error: any) {
						if (
							error?.response?.statusCode === 400 &&
							(error?.message?.includes('parse entities') ||
								error?.message?.includes('can\'t parse') ||
								error?.code === 'ETELEGRAM')
						) {
							this.logger.warn('Parse error, sending without formatting', { chatId });
							await this.bot.sendPhoto(chatId, state.photoFileId, {
								caption: state.message,
								...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
							});
						} else {
							throw error;
						}
						}
					} else if (state.photoUrl) {
						try {
							await this.bot.sendPhoto(chatId, state.photoUrl, {
								caption: state.message,
								...(state.parseMode ? { parse_mode: state.parseMode } : {}),
								...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
							});
						} catch (error: any) {
						if (
							error?.response?.statusCode === 400 &&
							(error?.message?.includes('parse entities') ||
								error?.message?.includes('can\'t parse') ||
								error?.code === 'ETELEGRAM')
						) {
							this.logger.warn('Parse error, sending without formatting', { chatId });
							await this.bot.sendPhoto(chatId, state.photoUrl, {
								caption: state.message,
								...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
							});
						} else {
							throw error;
						}
						}
					}
				} else {
					try {
						await this.bot.sendMessage(chatId, state.message || '', sendOptions);
					} catch (error: any) {
						if (
							error?.response?.statusCode === 400 &&
							(error?.message?.includes('parse entities') ||
								error?.message?.includes('can\'t parse') ||
								error?.code === 'ETELEGRAM')
						) {
							this.logger.warn('Parse error, sending without formatting', { chatId });
							const fallbackOptions: TelegramBot.SendMessageOptions = {
								...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
							};
							await this.bot.sendMessage(chatId, state.message || '', fallbackOptions);
						} else {
							throw error;
						}
					}
				}
			} catch (error) {
				this.logger.error('Failed to show preview', error);
				throw error;
			}

			const confirmKeyboard: TelegramBot.InlineKeyboardButton[][] = [
				[
					{ text: '✅ Подтвердить и продолжить', callback_data: 'newsletter_preview_confirm' },
					{ text: '❌ Отменить', callback_data: 'newsletter_cancel' },
				],
			];

			return this.bot.sendMessage(chatId, 'Подтвердите отправку:', {
				reply_markup: { inline_keyboard: confirmKeyboard },
			});
		};

		sendPreview().catch((error) => {
			this.logger.error('Failed to show preview', error);
			this.bot
				.sendMessage(
					chatId,
					'❌ Ошибка при создании предпросмотра. Возможно, некорректная Markdown разметка. Попробуйте исправить текст.',
				)
				.catch((err) => this.logger.error('Failed to send error message', err));
		});
	}

	private showSendOptions(chatId: number): void {
		const keyboard: TelegramBot.InlineKeyboardButton[][] = [
			[{ text: '🧪 Тестовая рассылка (на конкретный ID)', callback_data: 'newsletter_test' }],
			[{ text: '📤 Отправить всем', callback_data: 'newsletter_send_all' }],
			[{ text: '❌ Отменить', callback_data: 'newsletter_cancel' }],
		];

		this.bot
			.sendMessage(chatId, 'Выберите действие:', {
				reply_markup: { inline_keyboard: keyboard },
			})
			.catch((error) => this.logger.error('Failed to show send options', error));
	}

	private requestTestId(chatId: number): void {
		const state = this.states.get(chatId);
		if (!state) {
			return;
		}

		state.testMode = true;
		state.waitingForInput = true;
		this.states.set(chatId, state);

		let defaultIdsInfo = '';
		if (this.testUserIds.length > 0) {
			if (this.testUserIds.length <= 10) {
				defaultIdsInfo = `\n\n💡 Предустановленные ID (${this.testUserIds.length}): ${this.testUserIds.join(', ')}\n(отправьте "использовать" чтобы использовать их)`;
			} else {
				defaultIdsInfo = `\n\n💡 Предустановленные ID (${this.testUserIds.length}): ${this.testUserIds.slice(0, 5).join(', ')}...\n(отправьте "использовать" чтобы использовать все ${this.testUserIds.length} ID)`;
			}
		}

		this.bot
			.sendMessage(
				chatId,
				'Введите Telegram ID для тестовой рассылки:\n\n' +
					'• Один ID: просто число (например: 938460355)\n' +
					'• Несколько ID: массив в формате:\n' +
					'[938460355,\n784230707,\n494274334]' +
					defaultIdsInfo,
			)
			.catch((error) => this.logger.error('Failed to request test ID', error));
	}

	handleTestIdInput(chatId: number, text: string): void {
		const state = this.states.get(chatId);
		if (!state || !state.message) {
			return;
		}

		const trimmedText = text.trim();

		if (trimmedText.toLowerCase() === 'использовать' || trimmedText.toLowerCase() === 'use') {
			if (this.testUserIds.length === 0) {
				this.bot
					.sendMessage(chatId, '❌ Предустановленные ID не заданы. Введите ID вручную.')
					.catch((error) => this.logger.error('Failed to send error message', error));
				return;
			}
			this.sendTestMessages(chatId, this.testUserIds);
			return;
		}

		if (trimmedText.startsWith('[') && trimmedText.endsWith(']')) {
			try {
				const idsString = trimmedText.slice(1, -1);
				const ids = idsString
					.split(',')
					.map((id) => id.trim())
					.filter((id) => id !== '')
					.map((id) => Number(id))
					.filter((id) => !isNaN(id) && id > 0);

				if (ids.length === 0) {
					this.bot
						.sendMessage(
							chatId,
							'❌ Неверный формат массива ID. Пожалуйста, введите массив в формате:\n[938460355,\n784230707,\n494274334]',
						)
						.catch((error) => this.logger.error('Failed to send error message', error));
					return;
				}

				this.sendTestMessages(chatId, ids);
			} catch (error) {
				this.logger.error('Failed to parse ID array', error);
				this.bot
					.sendMessage(
						chatId,
						'❌ Ошибка при парсинге массива ID. Пожалуйста, введите массив в формате:\n[938460355,\n784230707,\n494274334]',
					)
					.catch((err) => this.logger.error('Failed to send error message', err));
			}
		} else {

			const testId = trimmedText;
			if (!testId || isNaN(Number(testId))) {
				this.bot
					.sendMessage(
						chatId,
						'❌ Неверный ID. Пожалуйста, введите числовой Telegram ID или массив в формате:\n[938460355,\n784230707,\n494274334]',
					)
					.catch((error) => this.logger.error('Failed to send error message', error));
				return;
			}

			this.sendTestMessage(chatId, Number(testId));
		}
	}

	private sendTestMessage(chatId: number, testUserId: number): void {
		const state = this.states.get(chatId);
		if (!state || !state.message) {
			return;
		}

		this.sendNewsletterMessage(
			testUserId,
			state.message,
			state.photoFileId,
			state.photoUrl,
			state.parseMode,
			state.buttonText,
			state.buttonUrl,
		)
			.then(() => {
				state.testMode = false;
				state.waitingForInput = false;
				this.states.set(chatId, state);

				this.bot
					.sendMessage(chatId, `✅ Тестовое сообщение успешно отправлено пользователю ${testUserId}`)
					.catch((error) => this.logger.error('Failed to send success message', error));
			})
			.catch((error) => {
				state.testMode = false;
				state.waitingForInput = false;
				this.states.set(chatId, state);

				this.logger.error('Failed to send test message', error);
				this.bot
					.sendMessage(
						chatId,
						`❌ Ошибка при отправке тестового сообщения: ${error instanceof Error ? error.message : 'Unknown error'}`,
					)
					.catch((err) => this.logger.error('Failed to send error message', err));
			});
	}

	/**
	 * Отправляет сообщение пользователю (с фото или без)
	 */
	private async sendNewsletterMessage(
		userId: number,
		message: string,
		photoFileId?: string,
		photoUrl?: string,
		parseMode?: 'Markdown' | 'MarkdownV2' | 'HTML',
		buttonText?: string,
		buttonUrl?: string,
	): Promise<void> {
		const keyboard: TelegramBot.InlineKeyboardButton[][] = [];
		if (buttonText && buttonUrl) {
			keyboard.push([
				{
					text: buttonText,
					url: buttonUrl,
				},
			]);
		}

		const commonOptions: TelegramBot.SendPhotoOptions | TelegramBot.SendMessageOptions = {
			...(parseMode ? { parse_mode: parseMode } : {}),
			...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
		};

		if (photoFileId || photoUrl) {
			if (photoFileId) {
				try {
					await this.bot.sendPhoto(userId, photoFileId, {
						caption: message,
						...(parseMode ? { parse_mode: parseMode } : {}),
						...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
					});
				} catch (error: any) {
					if (
						error?.response?.statusCode === 400 &&
						(error?.message?.includes('parse entities') ||
							error?.message?.includes('can\'t parse') ||
							error?.code === 'ETELEGRAM')
					) {
						this.logger.warn('Parse error, sending without formatting', {
							userId,
							error: error.message,
							messageLength: message.length,
							messagePreview: message.substring(0, 500),
							parseMode,
						});
						await this.bot.sendPhoto(userId, photoFileId, {
							caption: message,
							...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
						});
					} else {
						throw error;
					}
				}
			} else if (photoUrl) {
				try {
					await this.bot.sendPhoto(userId, photoUrl, {
						caption: message,
						...(parseMode ? { parse_mode: parseMode } : {}),
						...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
					});
				} catch (error: any) {
					if (
						error?.response?.statusCode === 400 &&
						(error?.message?.includes('parse entities') ||
							error?.message?.includes('can\'t parse') ||
							error?.code === 'ETELEGRAM')
					) {
						this.logger.warn('Parse error, sending without formatting', { userId });
						await this.bot.sendPhoto(userId, photoUrl, {
							caption: message,
							...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
						});
					} else {
						throw error;
					}
				}
			}
		} else {
			try {
				await this.bot.sendMessage(userId, message, commonOptions as TelegramBot.SendMessageOptions);
			} catch (error: any) {
				if (
					error?.response?.statusCode === 400 &&
					(error?.message?.includes('parse entities') ||
						error?.message?.includes('can\'t parse') ||
						error?.code === 'ETELEGRAM')
				) {
					this.logger.warn('Parse error, sending without formatting', { userId });
					const fallbackOptions: TelegramBot.SendMessageOptions = {
						...(keyboard.length > 0 ? { reply_markup: { inline_keyboard: keyboard } } : {}),
					};
					await this.bot.sendMessage(userId, message, fallbackOptions);
				} else {
					throw error;
				}
			}
		}
	}

	private async sendTestMessages(chatId: number, userIds: number[]): Promise<void> {
		const state = this.states.get(chatId);
		if (!state || !state.message) {
			return;
		}

		this.bot
			.sendMessage(chatId, `🚀 Начинаю тестовую рассылку на ${userIds.length} пользователей...`)
			.catch((error) => this.logger.error('Failed to send start message', error));

		let successCount = 0;
		let blockedCount = 0;
		let errorCount = 0;
		const errors: Array<{ userId: number; error: string }> = [];
		const successfulUsers: number[] = [];
		const blockedUsers: number[] = [];

		const startTime = Date.now();
		let lastRateLimitCheck = startTime;
		let messagesInCurrentSecond = 0;

		for (let i = 0; i < userIds.length; i++) {
			const userId = userIds[i];

			const now = Date.now();
			const timeSinceLastCheck = now - lastRateLimitCheck;

			if (timeSinceLastCheck >= 1000) {
				messagesInCurrentSecond = 0;
				lastRateLimitCheck = now;
			}

			if (messagesInCurrentSecond >= 29) {
				const waitTime = 1000 - timeSinceLastCheck;
				if (waitTime > 0) {
					await this.delay(waitTime);
					lastRateLimitCheck = Date.now();
					messagesInCurrentSecond = 0;
				}
			}

			try {
				await this.sendNewsletterMessage(
					userId,
					state.message,
					state.photoFileId,
					state.photoUrl,
					state.parseMode,
					state.buttonText,
					state.buttonUrl,
				);
				successCount++;
				successfulUsers.push(userId);
				messagesInCurrentSecond++;
				this.logger.info(`✅ Test message sent successfully to user ${userId}`);
			} catch (error) {
				if (this.isBotBlocked(error)) {
					blockedCount++;
					blockedUsers.push(userId);
					messagesInCurrentSecond++;
					this.logger.info(`🚫 Bot blocked by user ${userId} during test`);
				} else {
					errorCount++;
					const errorMessage = error instanceof Error ? error.message : 'Unknown error';
					errors.push({ userId, error: errorMessage });
					messagesInCurrentSecond++;
					this.logger.warn(`❌ Failed to send test message to user ${userId}`, { error: errorMessage });
				}
			}

			if (i < userIds.length - 1) {
				await this.delay(this.rateLimitDelay);
			}
		}

		state.testMode = false;
		state.waitingForInput = false;
		this.states.set(chatId, state);

		const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
		let report = `✅ Тестовая рассылка завершена!\n\n` +
			`📊 Всего: ${userIds.length}\n` +
			`✅ Успешно: ${successCount}\n` +
			`🚫 Заблокирован: ${blockedCount}\n` +
			`❌ Ошибок: ${errorCount}\n` +
			`⏱ Время: ${totalTime}с`;

		if (errors.length > 0 && errors.length <= 10) {
			report += '\n\n❌ Ошибки:\n';
			errors.forEach(({ userId, error }) => {
				report += `• ${userId}: ${error.substring(0, 50)}\n`;
			});
		} else if (errors.length > 10) {
			report += `\n\n❌ Первые 10 ошибок:\n`;
			errors.slice(0, 10).forEach(({ userId, error }) => {
				report += `• ${userId}: ${error.substring(0, 50)}\n`;
			});
			report += `... и еще ${errors.length - 10} ошибок`;
		}

		this.logger.info('Test newsletter sending completed', {
			total: userIds.length,
			successful: successCount,
			blocked: blockedCount,
			errors: errorCount,
			timeSeconds: totalTime,
			successfulUsers: successfulUsers,
			blockedUsers: blockedUsers,
		});

		this.bot
			.sendMessage(chatId, report)
			.catch((error) => this.logger.error('Failed to send test report', error));
	}

	private isBotBlocked(error: unknown): boolean {
		if (!error) return false;

		const errorMessage = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
		const errorCode = (error as any)?.response?.statusCode || (error as any)?.code;

		return (
			errorCode === 403 ||
			errorMessage.includes('bot was blocked') ||
			errorMessage.includes('chat not found') ||
			errorMessage.includes('user is deactivated') ||
			errorMessage.includes('bot blocked by user')
		);
	}

	private async startSending(chatId: number): Promise<void> {
		const state = this.states.get(chatId);
		if (!state || !state.message || !state.users || !state.userCount) {
			return;
		}

		this.bot
			.sendMessage(chatId, `🚀 Начинаю рассылку на ${state.userCount} пользователей...`)
			.catch((error) => this.logger.error('Failed to send start message', error));

		let successCount = 0;
		let blockedCount = 0;
		let errorCount = 0;
		const successfulUsers: number[] = [];
		const blockedUsers: number[] = [];
		const failedUsers: Array<{ userId: number; error: string }> = [];

		const startTime = Date.now();
		let lastRateLimitCheck = startTime;
		let messagesInCurrentSecond = 0;

		for (let i = 0; i < state.users.length; i++) {
			const user = state.users[i];
			const userId = Number(user.tgId);

			if (isNaN(userId)) {
				errorCount++;
				this.logger.warn(`Invalid user ID: ${user.tgId}`);
				continue;
			}

			const now = Date.now();
			const timeSinceLastCheck = now - lastRateLimitCheck;

			if (timeSinceLastCheck >= 1000) {
				messagesInCurrentSecond = 0;
				lastRateLimitCheck = now;
			}

			if (messagesInCurrentSecond >= 29) {
				const waitTime = 1000 - timeSinceLastCheck;
				if (waitTime > 0) {
					await this.delay(waitTime);
					lastRateLimitCheck = Date.now();
					messagesInCurrentSecond = 0;
				}
			}

			try {
				await this.sendNewsletterMessage(
					userId,
					state.message,
					state.photoFileId,
					state.photoUrl,
					state.parseMode,
					state.buttonText,
					state.buttonUrl,
				);
				successCount++;
				successfulUsers.push(userId);
				messagesInCurrentSecond++;
				this.logger.info(`✅ Message sent successfully to user ${userId}`);

				if ((i + 1) % 100 === 0) {
					this.bot
						.sendMessage(
							chatId,
							`📊 Прогресс: ${i + 1}/${state.userCount} | ✅ Успешно: ${successCount} | 🚫 Заблокирован: ${blockedCount} | ❌ Ошибок: ${errorCount}`,
						)
						.catch((err) => this.logger.error('Failed to send progress', err));
				}
			} catch (error) {
				if (this.isBotBlocked(error)) {
					blockedCount++;
					blockedUsers.push(userId);
					messagesInCurrentSecond++;
					this.logger.info(`🚫 Bot blocked by user ${userId}, skipping`);
				} else {
					errorCount++;
					const errorMessage = error instanceof Error ? error.message : 'Unknown error';
					failedUsers.push({ userId, error: errorMessage });
					messagesInCurrentSecond++;
					this.logger.warn(`❌ Failed to send message to user ${userId}`, { error: errorMessage });
				}
			}

			if (i < state.users.length - 1) {
				await this.delay(this.rateLimitDelay);
			}
		}

		const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
		let report = `✅ Рассылка завершена!\n\n` +
			`📊 Всего: ${state.userCount}\n` +
			`✅ Успешно: ${successCount}\n` +
			`🚫 Заблокирован: ${blockedCount}\n` +
			`❌ Ошибок: ${errorCount}\n` +
			`⏱ Время: ${totalTime}с`;

		if (failedUsers.length > 0) {
			report += `\n\n❌ Ошибки (первые 10):\n`;
			failedUsers.slice(0, 10).forEach(({ userId, error }) => {
				report += `• ${userId}: ${error.substring(0, 50)}\n`;
			});
			if (failedUsers.length > 10) {
				report += `... и еще ${failedUsers.length - 10} ошибок`;
			}
		}

		this.logger.info('Newsletter sending completed', {
			total: state.userCount,
			successful: successCount,
			blocked: blockedCount,
			errors: errorCount,
			timeSeconds: totalTime,
			successfulUsers: successfulUsers.slice(0, 100),
			blockedUsers: blockedUsers.slice(0, 100),
		});

		this.bot
			.sendMessage(chatId, report)
			.catch((error) => this.logger.error('Failed to send final report', error));

		this.states.delete(chatId);
	}

	private cancelNewsletter(chatId: number): void {
		this.states.delete(chatId);
		this.bot
			.sendMessage(chatId, '❌ Рассылка отменена')
			.catch((error) => this.logger.error('Failed to send cancel message', error));
	}


	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

