type LogMeta = Record<string, unknown>;

export default class Logger {
	private readonly isDevelopment: boolean;

	constructor() {
		this.isDevelopment = process.env.NODE_ENV !== 'production';
	}

	info(message: string, meta: LogMeta = {}): void {
		if (this.isDevelopment) {
			console.log(`[INFO] ${message}`, meta);
		} else {
			console.log(
				JSON.stringify({
					level: 'info',
					message,
					...meta,
					timestamp: new Date().toISOString(),
				}),
			);
		}
	}

	error(message: string, error: unknown = null): void {
		if (this.isDevelopment) {
			console.error(`[ERROR] ${message}`, error);
		} else {
			const errorObject =
				error && typeof error === 'object'
					? {
							error: (error as Error).message ?? String(error),
							stack: (error as Error).stack,
					  }
					: { error };

			console.error(
				JSON.stringify({
					level: 'error',
					message,
					...errorObject,
					timestamp: new Date().toISOString(),
				}),
			);
		}
	}

	warn(message: string, meta: LogMeta = {}): void {
		if (this.isDevelopment) {
			console.warn(`[WARN] ${message}`, meta);
		} else {
			console.warn(
				JSON.stringify({
					level: 'warn',
					message,
					...meta,
					timestamp: new Date().toISOString(),
				}),
			);
		}
	}

	debug(message: string, meta: LogMeta = {}): void {
		if (this.isDevelopment) {
			console.log(`[DEBUG] ${message}`, meta);
		}
	}
}
