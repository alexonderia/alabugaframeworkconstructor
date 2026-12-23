export {};

const search = document.querySelector<HTMLInputElement>('#docs-search');
const sections = [...document.querySelectorAll<HTMLElement>('.docs-nav-section')];
const empty = document.querySelector<HTMLElement>('.docs-search-empty');

function filterTopics() {
  const query = search?.value.trim().toLocaleLowerCase() ?? '';
  let count = 0;
  for (const section of sections) {
    let visible = 0;
    for (const topic of section.querySelectorAll<HTMLAnchorElement>('.docs-topic')) {
      topic.hidden = !topic.textContent?.toLocaleLowerCase().includes(query);
      if (!topic.hidden) visible++;
    }
    section.hidden = visible === 0;
    count += visible;
  }
  if (empty) empty.hidden = count !== 0;
}
search?.addEventListener('input', filterTopics);
document.addEventListener('keydown', (event) => {
  const target = event.target;
  if (
    event.key === '/' &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.metaKey &&
    !(
      target instanceof HTMLElement &&
      (target.closest('input, textarea, select') || target.isContentEditable)
    )
  ) {
    event.preventDefault();
    search?.focus();
  }
  if (event.key === 'Escape' && document.activeElement === search && search) {
    search.value = '';
    filterTopics();
  }
});

// Keep the selected topic visible in the independently scrolling sidebar.
const current = document.querySelector<HTMLElement>('.docs-topic[aria-current="page"]');
const mobile = window.matchMedia('(max-width: 700px)').matches;
const scroller = document.querySelector<HTMLElement>(mobile ? '.docs-topics' : '.docs-sidebar');
if (current && scroller) {
  const item = current.getBoundingClientRect();
  const container = scroller.getBoundingClientRect();
  if (mobile) {
    if (item.left < container.left) scroller.scrollLeft += item.left - container.left;
    else if (item.right > container.right) scroller.scrollLeft += item.right - container.right;
  } else {
    if (item.top < container.top) scroller.scrollTop += item.top - container.top;
    else if (item.bottom > container.bottom) scroller.scrollTop += item.bottom - container.bottom;
  }
}
