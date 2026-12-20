import { LANGUAGE_FORMAT } from './parse_language';
import type { TLanguageDoc } from './types/t_language';

/**
 * Writes a language as the text of a `.lang` file: what `parseLanguageDoc` reads back, its texts in
 * the order they are in.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param doc The language.
 * @returns The file's text.
 *
 * @example
 * ```ts
 * import { serializeLanguageDoc } from 'nacatamalon/authoring';
 *
 * const text = serializeLanguageDoc({ format: 1, kind: 'language', name: 'Español', texts: { 'menu.play': 'JUGAR' } });
 * console.log(text);
 * ```
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const serializeLanguageDoc = (doc: TLanguageDoc): string => {
    const { name, texts, format: _format, kind: _kind, ...rest } = doc;
    return `${JSON.stringify({ format: LANGUAGE_FORMAT, kind: 'language', ...(name !== undefined ? { name } : {}), ...rest, texts }, null, 4)}\n`;
};
