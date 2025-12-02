import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

export interface AppConfig {
	port: number;
	env: string;
	frontendUrl: string;
}

export interface UserConfig {
	defaultBonusCount: number;
	maxTransactionAmount: number;
	bonusPercentage: number;
	systemUserCode: string;
}

export interface OffersConfig {
	birthdayDaysBefore: number;
	birthdayDaysAfter: number;
}

export interface DatabasePoolConfig {
	max: number;
	min: number;
	acquire: number;
	idle: number;
}

export interface DatabaseConfig {
	username: string;
	password: string;
	host: string;
	database: string;
	port: number;
	dialect: 'postgres';
	logging: false | ((query: string) => void);
	pool: DatabasePoolConfig;
}

export interface ServerConfig {
	port: number;
	host: string;
}

export interface TelegramConfig {
	botToken?: string;
	miniAppUrl?: string;
	webhookUrl: string | null;
}

export interface JwtConfig {
	secret: string;
	refreshSecret: string;
	accessTokenExpiry: string;
	refreshTokenExpiry: string;
}

export interface CorsConfig {
	origin: string;
	methods: string[];
	allowedHeaders: string[];
}

export interface Config {
	app: AppConfig;
	user: UserConfig;
	offers: OffersConfig;
	database: DatabaseConfig;
	server: ServerConfig;
	telegram: TelegramConfig;
	jwt: JwtConfig;
	cors: CorsConfig;
	validate(this: Config): true;
}

const config: Config = {
	app: {
		port: Number(process.env.BACKEND_LOCAL_PORT) || 3001,
		env: process.env.NODE_ENV || 'development',
		frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
	},
	user: {
		defaultBonusCount: Number(process.env.DEFAULT_BONUS_COUNT) || 500,
		maxTransactionAmount: Number(process.env.MAX_TRANSACTION_AMOUNT) || 1500,
		bonusPercentage: Number(process.env.BONUS_PERCENTAGE) || 1,
		systemUserCode: process.env.SYSTEM_USER_CODE || 'SYSTEM',
	},
	offers: {
		birthdayDaysBefore: Number(process.env.BIRTHDAY_DAYS_BEFORE) || 5,
		birthdayDaysAfter: Number(process.env.BIRTHDAY_DAYS_AFTER) || 5,
	},
	database: {
		username: process.env.PG_USER || 'admin',
		password: process.env.PG_PASSWORD || 'admin123',
		host: process.env.PG_HOST || 'localhost',
		database: process.env.PG_DATABASE || 'priority_dev',
		port: 5432,
		dialect: 'postgres',
		logging: process.env.NODE_ENV === 'development' ? console.log : false,
		pool: {
			max: 10,
			min: 0,
			acquire: 30000,
			idle: 10000,
		},
	},
	server: {
		port: 3001,
		host: '0.0.0.0',
	},
	telegram: {
		botToken: process.env.BOT_TOKEN,
		miniAppUrl: process.env.MINI_APP_URL,
		webhookUrl: process.env.SERVER_URL ? `${process.env.SERVER_URL}/webhook/telegram` : null,
	},
	jwt: {
		secret: process.env.JWT_SECRET || 'ATHGft4PI3TUNqZ7AWse1ivPEdhj6dYPy0nx60d/kr0=',
		refreshSecret: process.env.JWT_REFRESH_SECRET || 'refresh_secret_key',
		accessTokenExpiry: '15m',
		refreshTokenExpiry: '7d',
	},
	cors: {
		origin: process.env.FRONTEND_URL || 'http://localhost:5173',
		methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
		allowedHeaders: ['Content-Type', 'Authorization'],
	},
	validate(this: Config) {
		const errors: string[] = [];

		// TODO: implement validation

		return true;
	},
};

export interface SequelizeEnvironmentConfig {
	username: string;
	password: string;
	database: string;
	host: string;
	port: number;
	dialect: 'postgres';
	logging: boolean | ((query: string) => void);
	pool?: DatabasePoolConfig;
	ssl?: boolean;
}

export const development: SequelizeEnvironmentConfig = {
	username: process.env.PG_USER || '',
	password: process.env.PG_PASSWORD || '',
	database: process.env.PG_DATABASE || '',
	host: process.env.PG_HOST || 'localhost',
	port: Number(process.env.PG_PORT) || 5432,
	dialect: 'postgres',
	logging: false,
	pool: {
		max: 5,
		min: 0,
		acquire: 30000,
		idle: 10000,
	},
};

export const test: SequelizeEnvironmentConfig = {
	username: process.env.PG_USER || '',
	password: process.env.PG_PASSWORD || '',
	database: process.env.PG_DATABASE_TEST || '',
	host: process.env.PG_HOST || 'localhost',
	port: 5432,
	dialect: 'postgres',
	logging: false,
};

export const production: SequelizeEnvironmentConfig = {
	username: process.env.PG_USER || '',
	password: process.env.PG_PASSWORD || '',
	database: process.env.PG_DATABASE || '',
	host: process.env.PG_HOST || '',
	port: Number(process.env.PG_PORT) || 5432,
	dialect: 'postgres',
	logging: false,
	ssl: process.env.NODE_ENV === 'production',
	pool: {
		max: 10,
		min: 0,
		acquire: 30000,
		idle: 10000,
	},
};

export default config;
