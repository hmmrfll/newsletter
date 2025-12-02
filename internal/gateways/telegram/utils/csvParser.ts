import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';

export interface CSVUser {
	tgId: string;
	name?: string;
}

export default class CSVParser {

	static parseUsersFromCSV(filePath: string): CSVUser[] {
		const fullPath = path.isAbsolute(filePath) ? filePath : path.join(process.cwd(), filePath);

		if (!fs.existsSync(fullPath)) {
			throw new Error(`CSV file not found: ${fullPath}`);
		}

		let fileContent = fs.readFileSync(fullPath, 'utf-8');

		if (fileContent.charCodeAt(0) === 0xfeff) {
			fileContent = fileContent.slice(1);
		}

		const records = parse(fileContent, {
			columns: true,
			skip_empty_lines: true,
			delimiter: ';',
			quote: '"',
			trim: true,
			bom: true,
		}) as Record<string, string>[];

		const usersMap = new Map<string, CSVUser>();

		for (const record of records) {
			const tgId = record['Идентификатор внутри мессенджера']?.trim();
			const name = record['Имя']?.trim();

			if (tgId && tgId !== '' && !isNaN(Number(tgId))) {
				if (!usersMap.has(tgId)) {
					usersMap.set(tgId, {
						tgId,
						name: name || undefined,
					});
				}
			}
		}

		return Array.from(usersMap.values());
	}

	static countUsers(filePath: string): number {
		const users = this.parseUsersFromCSV(filePath);
		return users.length;
	}
}

