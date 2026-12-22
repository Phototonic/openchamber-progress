// The plan document: its captured text, what is known about it, and the full reading view with Find.
import type { Loadable } from './view-context.ts';
import { resolveLanguage } from './i18n.ts';
import { isMarkdownDocument, parseDocumentMarkdown, renderDocumentMarkdown } from './document-markdown.ts';
import { documentFind } from './document-find.ts';
import { baseName } from './format.ts';
import { documentStateText, type DocumentBody, type PlanView } from './model.ts';
import { age, button, el, testid, type Env } from './components.ts';
import { partState } from './notices.ts';
import { shellCopy } from './plan-header.ts';
import { say } from './view-copy.ts';

export function documentView(owner: HTMLElement, locale: string, back: () => void, documentBlock: HTMLElement, comparison?: HTMLElement) {
  const box = testid(el('section', 'ap-document-view'), 'document-view');
  const head = el('header', 'ap-document-heading');
  button(head, 'document-back', shellCopy(locale).back, back, 'ghost');
  const fallback = { en: 'Document', ru: 'Документ', 'zh-CN': '文档' }[resolveLanguage('auto', locale)];
  const title = testid(el('h3', 'ap-doc-title', documentBlock.dataset.captureName || fallback), 'document-heading');
  title.tabIndex = -1;
  head.append(title);
  box.append(head, documentBlock);
  if (comparison) box.append(comparison);
  documentFind(box, head, documentBlock, resolveLanguage('auto', locale), comparison);
  owner.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || (event.target as Element).closest('[role="menu"],[role="listbox"]')) return;
    event.preventDefault(); back();
  });
  return box;
}

/**
 * Read-only captured document, fetched on demand, without loading document assets.
 * A retained earlier capture stays readable when the latest read failed.
 */
export function documentBlock(plan: PlanView, env: Env, mode: 'disclosure' | 'inline', doc: { get: () => Loadable<DocumentBody> | null; request: () => void }) {
  const ref = plan.document;
  const wrap = testid(el(mode === 'disclosure' ? 'details' : 'section', 'ap-doc'), `document-${plan.id}`);
  wrap.dataset.state = ref.state;
  const label = `${say('Plan document', env.locale)}${ref.path ? ` · ${baseName(ref.path)}` : ''}`;
  if (mode === 'disclosure') wrap.append(el('summary', '', label));
  if (ref.state === 'unbound') { wrap.append(el('p', 'ap-note', documentStateText('unbound', env.locale))); return wrap; }
  if (ref.state !== 'captured') wrap.append(testid(el('p', 'ap-doc-warn', documentStateText(ref.state, env.locale)), 'document-state'));
  if (ref.captureId === undefined) {
    if (ref.state !== 'captured') wrap.append(el('p', 'ap-note', say('No earlier capture is available.', env.locale)));
    return wrap;
  }
  const body = el('div', 'ap-doc-body');
  const fill = () => {
    body.replaceChildren();
    const value = doc.get();
    // Names this reading for Find (document-find.ts) while its text is shown or being read again.
    wrap.dataset.findKey = `${plan.key}@${ref.captureId}`;
    if (!value || value.state !== 'ready') { body.append(partState('document-loading', say('the document', env.locale), value, doc.request, env.locale)); return; }
    const d = value.value;
    // The body is kept while later reports leave its capture unchanged: the listed plan has the newer facts about it.
    const facts = d.captureId !== undefined && d.captureId === ref.captureId ? ref : d.ref;
    if (facts.path) wrap.dataset.captureName = baseName(facts.path);
    if (d.text === null) { delete wrap.dataset.findKey; body.append(el('p', 'ap-note', say('The captured text is not available.', env.locale))); return; }
    const tokens = isMarkdownDocument(facts.path) ? parseDocumentMarkdown(d.text) : null;
    const preview = testid(tokens ? el('div', 'ap-doc-markdown') : el('pre'), 'document-text');
    preview.tabIndex = 0;
    preview.dataset.scrollKey = `doc-${plan.key}-${d.captureId ?? d.ref.captureId ?? ''}`;
    if (tokens) renderDocumentMarkdown(preview, tokens, env.locale, env.openDocumentUrl);
    else preview.textContent = d.text;
    if (d.historical) body.append(testid(el('p', 'ap-doc-warn', say('A newer capture was recorded while this loaded. This is the earlier capture.', env.locale)), 'document-historical'));
    const language = resolveLanguage('auto', env.locale);
    const labels = {
      en: ['Saved ', 'Last good capture · ', 'not rechecked', 'Task list confirmed', 'Not the current file'],
      ru: ['Сохранено ', 'Последний успешный снимок · ', 'без повторной проверки', 'Список задач сверен', 'Не текущий файл'],
      'zh-CN': ['保存于', '上次成功采集 · ', '未复查', '任务列表已确认', '不是当前文件'],
    }[language];
    const note = el('p', 'ap-note ap-doc-facts');
    if (facts.capturedAt) note.append(age(facts.capturedAt, env, ref.state === 'captured' ? labels[0] : labels[1], true));
    if (facts.checklistSynchronized) note.append(el('span', '', labels[3]));
    if (ref.state === 'captured') {
      // Short on screen; the full statement is what assistive technology and the tooltip read.
      const statement = say('The current file has not been rechecked since this capture.', env.locale);
      const rechecked = testid(el('span', '', ''), 'document-not-rechecked');
      rechecked.title = statement;
      const visible = el('span', '', labels[2]);
      visible.setAttribute('aria-hidden', 'true');
      rechecked.append(visible, el('span', 'ap-sr', statement));
      note.append(rechecked);
    } else note.append(el('span', '', labels[4]));
    body.append(note);
    body.append(preview);
  };
  if (mode === 'disclosure') {
    wrap.addEventListener('toggle', () => {
      if ((wrap as HTMLDetailsElement).open) { if (wrap.dataset.languageRestore !== 'true') doc.request(); fill(); }
      else delete wrap.dataset.languageRestore;
    });
    if (doc.get()) fill();
  } else { if (!doc.get()) doc.request(); fill(); }
  wrap.append(body);
  return wrap;
}
