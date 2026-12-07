export function hasPolishBook(state) {
  return state.active?.startsWith('data/books/') && (state.documents.get(state.active)?.entries || []).some((entry) => String(entry.polish || '').trim());
}

export function createLanguageRenderer({ state, markdownMarkup }) {
  function displayedLanguagesFor(entry) {
    const available = ['english', 'polish', 'german', 'latin'].filter((language) => String(entry[language] || '').trim());
    if (!available.length) return [];
    const translation = hasPolishBook(state) && state.bookLanguage === 'polish' ? 'polish' : 'english';
    const translated = available.includes(translation) ? translation : (available.includes('english') ? 'english' : (available.includes('polish') ? 'polish' : null));
    const original = ['german', 'latin'].find((language) => available.includes(language));
    const languages = state.language === 'original' ? [translated, original].filter(Boolean) : [translated].filter(Boolean);
    return languages.length ? languages : available.slice(0, 1);
  }

  function languageMarkup(entry, transformText = (markup) => markup, renderMarkdown = markdownMarkup) {
    const displayedLanguages = displayedLanguagesFor(entry);
    if (!displayedLanguages.length) return '';
    return `<div class="text-grid ${displayedLanguages.length === 1 ? 'single' : ''}">${displayedLanguages.map((language) => `<div class="language"><div class="text">${transformText(renderMarkdown(entry[language], language === 'english'), language)}</div></div>`).join('')}</div>`;
  }

  return { displayedLanguagesFor, languageMarkup };
}
