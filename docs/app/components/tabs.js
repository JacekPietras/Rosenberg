export function createTabs({ state, escapeHtml, clearScreenCaches, savePreferences, rerender }) {
  function render() {
    const tabs = [
      { path: 'books', label: 'Books' },
      ...(state.manifest.notes ? [{ path: 'data/notes/notes.json', label: 'Notes' }] : []),
      { path: 'documents', label: 'Documents' },
      { path: 'seals', label: 'Seals' },
      { path: 'map', label: 'Map' },
      { path: 'images', label: 'Images' },
      { path: 'tree', label: 'Tree' },
    ];
    const entityPageIsActive = Boolean(state.person || state.place);
    const bookIsActive = !entityPageIsActive && (state.active === 'books' || state.manifest.books.some((book) => book.path === state.active));
    const imagesAreActive = !entityPageIsActive && state.active.startsWith('images/');
    const tabsElement = document.querySelector('#tabs');
    const bookTabsElement = document.querySelector('#book-tabs');
    const imagesPath = imagesAreActive ? state.active : 'images/all';
    const renderLink = ({ path, label }, className, active) => {
      const params = new URLSearchParams(path.startsWith('data/')
        ? { document: path }
        : { tab: path === 'images' ? imagesPath : path });
      return `<a class="${className}${active ? ' active' : ''}" href="?${params}" data-path="${escapeHtml(path)}"${active ? ' aria-current="page"' : ''}>${escapeHtml(label)}</a>`;
    };
    tabsElement.innerHTML = tabs.map((tab) => renderLink(tab, 'tab',
      tab.path === 'books' ? bookIsActive : tab.path === 'images' ? imagesAreActive : !entityPageIsActive && state.active === tab.path)).join('');
    bookTabsElement.innerHTML = bookIsActive
      ? state.manifest.books.map((book) => renderLink(book, 'subtab', state.active === book.path)).join('')
      : '';
    document.querySelectorAll('.tab, .subtab').forEach((link) => link.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const requestedPath = link.dataset.path;
      const nextActive = requestedPath === 'books'
        ? (state.focusedSourcesOnly || state.sealSourcesOnly ? 'books' : state.manifest.books.some((book) => book.path === state.active) ? state.active : state.manifest.books[0]?.path || 'documents')
        : requestedPath === 'images' ? imagesPath : requestedPath;
      state.navigationRecord = null;
      state.navigationRecordSource = null;
      state.recordSource = null;
      if (nextActive !== state.active) clearScreenCaches();
      history.replaceState(null, '', link.href);
      state.active = nextActive;
      state.place = null;
      state.person = null;
      savePreferences();
      render();
      rerender();
    }));
  }

  return { render };
}
