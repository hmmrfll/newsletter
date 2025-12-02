import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';


function extractTgIds(): void {
	const csvFilePath = path.join(process.cwd(), 'uploads', 'report_147725_part1.csv');

	if (!fs.existsSync(csvFilePath)) {
		console.error(`❌ Файл не найден: ${csvFilePath}`);
		process.exit(1);
	}

	console.log(`📖 Читаю файл: ${csvFilePath}`);

	let fileContent = fs.readFileSync(csvFilePath, 'utf-8');

	if (fileContent.charCodeAt(0) === 0xfeff) {
		fileContent = fileContent.slice(1);
		console.log('🔧 Удален BOM из файла');
	}

	try {
		const records = parse(fileContent, {
			columns: true,
			skip_empty_lines: true,
			delimiter: ';',
			quote: '"',
			trim: true,
			bom: true,
		}) as Record<string, string>[];

		console.log(`📊 Найдено записей: ${records.length}`);

		const tgIdsSet = new Set<string>();

		for (const record of records) {
			const tgId = record['Идентификатор внутри мессенджера']?.trim();

			if (tgId && tgId !== '' && !isNaN(Number(tgId)) && Number(tgId) > 0) {
				tgIdsSet.add(tgId);
			}

			const tgIdOrder = record['tg_id [order]']?.trim();
			if (tgIdOrder && tgIdOrder !== '' && !isNaN(Number(tgIdOrder)) && Number(tgIdOrder) > 0) {
				tgIdsSet.add(tgIdOrder);
			}
		}

		const tgIds = Array.from(tgIdsSet)
			.map((id) => Number(id))
			.filter((id) => !isNaN(id) && id > 0)
			.sort((a, b) => a - b);

		console.log(`✅ Найдено уникальных tg_id: ${tgIds.length}\n`);

		const formattedIds = tgIds.map((id, index) => {
			const isLast = index === tgIds.length - 1;
			return `${id}${isLast ? '' : ','}`;
		});

		const outputContent = `[\n${formattedIds.join('\n')}\n]`;

		const outputFilePath = path.join(process.cwd(), 'uploads', 'tg_ids.txt');
		fs.writeFileSync(outputFilePath, outputContent, 'utf-8');

		console.log(`📄 Результат сохранен в файл: ${outputFilePath}`);
		console.log(`📊 Всего ID: ${tgIds.length}`);
		console.log(`💾 Размер файла: ${(outputContent.length / 1024).toFixed(2)} KB`);

	} catch (error) {
		console.error('❌ Ошибка при парсинге CSV:', error);
		process.exit(1);
	}
}

extractTgIds();

