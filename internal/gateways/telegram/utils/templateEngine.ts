import fs from 'fs';
import path from 'path';

export default class TemplateEngine {
	private readonly templatesPath: string;
	private readonly templatesCache: Map<string, string>;

	constructor(templatesPath: string) {
		this.templatesPath = templatesPath;
		this.templatesCache = new Map();
	}

	private loadTemplate(templateName: string): string {
		if (this.templatesCache.has(templateName)) {
			return this.templatesCache.get(templateName) as string;
		}

		const templatePath = path.join(this.templatesPath, `${templateName}.md`);

		if (!fs.existsSync(templatePath)) {
			throw new Error(`Template not found: ${templateName}`);
		}

		const template = fs.readFileSync(templatePath, 'utf8');
		this.templatesCache.set(templateName, template);

		return template;
	}

	render(templateName: string, data: Record<string, unknown>): string {
		let template = this.loadTemplate(templateName);

		for (const [key, value] of Object.entries(data)) {
			const placeholder = new RegExp(`{{${key}}}`, 'g');
			const replacement = value === null || value === undefined ? '' : String(value);
			template = template.replace(placeholder, replacement);
		}

		return template;
	}

	clearCache(): void {
		this.templatesCache.clear();
	}
}

