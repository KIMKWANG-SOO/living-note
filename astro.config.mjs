// @ts-check

import { readFileSync } from 'node:fs';

import { unified } from '@astrojs/markdown-remark';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

import remarkKoreanFixes from './src/plugins/remark-korean-fixes.mjs';

const BLOG_DIR = new URL('./src/content/blog/', import.meta.url);

// Read pubDate/updatedDate straight from a post's frontmatter so the sitemap
// reports the post's real last-modified date instead of "now" on every build.
function getBlogPostLastmod(slug) {
	try {
		const raw = readFileSync(new URL(`${slug}.md`, BLOG_DIR), 'utf-8');
		const pubMatch = raw.match(/^pubDate:\s*['"]?([\d-]+)['"]?/m);
		const updatedMatch = raw.match(/^updatedDate:\s*['"]?([\d-]+)['"]?/m);
		const dateStr = updatedMatch?.[1] ?? pubMatch?.[1];
		return dateStr ? new Date(dateStr).toISOString() : undefined;
	} catch {
		return undefined;
	}
}

// https://astro.build/config
export default defineConfig({
	site: 'https://living-note.kr',
	markdown: {
		// 한국어 본문의 자동링크 괄호 깨짐과 "**…)**조사" 굵게 깨짐을 바로잡는다.
		// Astro 7부터 markdown.remarkPlugins는 deprecated — unified 프로세서에 직접 넘긴다.
		processor: unified({ remarkPlugins: [remarkKoreanFixes] }),
	},
	integrations: [
		mdx(),
		sitemap({
			// 태그별 카테고리 페이지(/category/<tag>/)는 대부분 글 1~2편짜리 얇은 목록이라
			// 구글에 "가치가 낮은 콘텐츠"로 대량 색인되는 걸 막기 위해 사이트맵에서 제외한다.
			// (전체 카테고리 개요 페이지 /category/ 는 유지)
			filter: (page) => !/\/category\/.+\//.test(new URL(page).pathname),
			serialize(item) {
				const match = item.url.match(/\/blog\/([^/]+)\/$/);
				const lastmod = match && getBlogPostLastmod(match[1]);
				if (lastmod) {
					item.lastmod = lastmod;
				} else {
					delete item.lastmod;
				}
				return item;
			},
		}),
	],
});
