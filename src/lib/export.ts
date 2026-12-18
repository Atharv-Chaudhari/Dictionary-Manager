import type { DictionaryWord } from '../types';

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportDictionaryJson(words: DictionaryWord[]) {
  const payload = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      totalWords: words.length,
      words,
    },
    null,
    2
  );
  triggerDownload(`word-shelf-${new Date().toISOString().slice(0, 10)}.json`, payload, 'application/json');
}

function escapeCsvCell(value: string): string {
  const cleaned = value.replace(/\r?\n/g, ' ').trim();
  if (cleaned.includes(',') || cleaned.includes('"')) {
    return `"${cleaned.replace(/"/g, '""')}"`;
  }
  return cleaned;
}

export function exportDictionaryCsv(words: DictionaryWord[]) {
  const headers = [
    'Word',
    'Part of Speech',
    'Pronunciation',
    'Difficulty',
    'Mastered',
    'Definition',
    'Example',
    'Synonyms',
    'Memory Hook',
  ];
  const rows = words.map((w) => [
    escapeCsvCell(w.word),
    escapeCsvCell(w.partOfSpeech || ''),
    escapeCsvCell(w.pronunciation || ''),
    escapeCsvCell(w.difficulty || 'medium'),
    w.mastered ? 'Yes' : 'No',
    escapeCsvCell(w.definition || ''),
    escapeCsvCell(w.examples?.[0] || ''),
    escapeCsvCell((w.synonyms || []).slice(0, 5).join('; ')),
    escapeCsvCell(w.learningAids?.memoryHook || ''),
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  triggerDownload(`word-shelf-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
}

export function exportAnkiTsv(words: DictionaryWord[]) {
  const lines = words.map((w) => {
    const front = `${w.word}${w.pronunciation ? ` (${w.pronunciation})` : ''}`.replace(/\t/g, ' ');
    const backParts = [
      `[${w.partOfSpeech || 'word'}] ${w.definition}`,
      w.examples?.[0] ? `Example: ${w.examples[0]}` : '',
      w.learningAids?.memoryHook ? `Hook: ${w.learningAids.memoryHook}` : '',
    ].filter(Boolean);
    return `${front}\t${backParts.join(' | ').replace(/[\t\r\n]+/g, ' ')}`;
  });
  triggerDownload(`word-shelf-anki-${new Date().toISOString().slice(0, 10)}.tsv`, lines.join('\n'), 'text/tab-separated-values');
}

export function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function getDailySpotlightIndex(total: number): number {
  if (total <= 0) return 0;
  const now = new Date();
  const daySeed = now.getFullYear() * 372 + (now.getMonth() + 1) * 31 + now.getDate();
  return daySeed % total;
}
