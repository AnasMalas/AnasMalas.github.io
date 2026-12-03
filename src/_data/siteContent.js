const linkedin = require('./linkedin');
const presentation = require('./presentation');
const studioContent = require('./studioContent.json');

const sectionFor = (item, fallback) => presentation[item.slug]?.section || fallback;
const dateFor = (item) => presentation[item.slug]?.date || '';
const newestFirst = (a, b) => dateFor(b).localeCompare(dateFor(a));
const storedOrder = (items, section) => {
  const preferred = studioContent.order?.[section] || [];
  const rank = new Map(preferred.map((slug, index) => [slug, index]));
  return [...items].sort((a, b) => {
    const aRank = rank.has(a.slug) ? rank.get(a.slug) : Number.MAX_SAFE_INTEGER;
    const bRank = rank.has(b.slug) ? rank.get(b.slug) : Number.MAX_SAFE_INTEGER;
    return aRank - bRank;
  });
};

const decorate = (item, section, kind) => ({
  ...item,
  ...(studioContent.posts?.[item.slug]?.source || {}),
  studio: studioContent.posts?.[item.slug] || null,
  section,
  kind,
  displayTitle: presentation[item.slug]?.displayTitle || '',
  fullPageUrl: `/${section}/${item.slug}/`,
  sectionUrl: section === 'articles' ? '/' : `/${section}/`
});

// Pages of their own, listed beside the imported posts. placeholder: a card with no Expand button.
const specialArticles = [{
  slug: '7999',
  title: "Winning Comma AI's PCB Golf Contest, Defending the Crown, and giving it and its secrets away.",
  paragraphs: ['Going in depth on how I miniaturized Project 9999 and Project 7999 to top the leaderboard. Project 7999 is now fully open source!'],
  source: '',
  section: 'articles',
  kind: 'Article',
  fullPageUrl: '/7999/',
  sectionUrl: '/',
  placeholder: true,
  studio: null
}];

const articles = storedOrder([
  ...linkedin.articles.filter((item) => sectionFor(item, 'article') === 'article'),
  ...linkedin.projects.filter((item) => sectionFor(item, 'project') === 'article')
].sort(newestFirst).map((item) => decorate(item, 'articles', 'Article')).concat(specialArticles), 'articles');

const linkedProjects = linkedin.projects
  .filter((item) => sectionFor(item, 'project') === 'project')
  .sort(newestFirst)
  .map((item) => decorate(item, 'projects', 'Project'));

const specialProjects = [{
  slug: 'bcv2',
  title: '',
  paragraphs: ['My second PCB business card, and a USB PD power supply you can carry anywhere.'],
  source: '',
  section: 'projects',
  kind: 'Project',
  displayTitle: studioContent.pages?.bcv2?.title || 'The Negotiator II',
  fullPageUrl: '/bcv2/',
  sectionUrl: '/projects/',
  placeholder: true,
  studio: studioContent.pages?.bcv2 || null
}, {
  slug: '7999',
  title: 'Project 7999',
  paragraphs: ['My second PCB Golf competition submission, 2999 mm³ and only single layer.'],
  source: '',
  section: 'projects',
  kind: 'Project',
  fullPageUrl: '/7999/',
  sectionUrl: '/projects/',
  placeholder: true,
  studio: null
}];

const projects = storedOrder([...linkedProjects, ...specialProjects].sort(newestFirst), 'projects');

const openSource = storedOrder(linkedin.projects
  .filter((item) => sectionFor(item, 'project') === 'open-source')
  .sort(newestFirst)
  .map((item) => decorate(item, 'open-source', 'Open source')), 'open-source');

module.exports = {
  articles,
  projects,
  // Search lists a page once, under Articles, when it is in both lists.
  searchProjects: projects.filter((project) => !articles.some((article) => article.fullPageUrl === project.fullPageUrl)),
  openSource,
  // Posts that get a page from post-page.njk; pages of their own are left out.
  all: [...articles.filter((item) => !specialArticles.includes(item)), ...linkedProjects, ...openSource]
};
