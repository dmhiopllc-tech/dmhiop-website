"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

const contentDir = path.join(root, "blog-content");
const componentDir = path.join(root, "components");
const outputDir = path.join(root, "blog");

function read(file) {
  return fs.readFileSync(file, "utf8");
}

function readJSON(file) {
  return JSON.parse(read(file));
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
}

function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function schemaJSON(value) {
  return JSON.stringify(value, null, 2)
    .replace(/</g, "\\u003c");
}

function render(template, values) {
  return template.replace(
    /\{\{([A-Z_]+)\}\}/g,
    function (_, key) {
      if (!Object.prototype.hasOwnProperty.call(values, key)) {
        throw new Error("Missing template value: " + key);
      }

      return String(values[key]);
    }
  );
}

function validDate(value) {
  if (!value) return false;

  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

function displayDate(value) {
  if (!validDate(value)) return "";

  return new Date(value + "T12:00:00Z")
    .toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC"
    });
}

const config = readJSON(
  path.join(contentDir, "config.json")
);

const siteUrl = config.siteUrl.replace(/\/+$/, "");

const articleTemplate = read(
  path.join(componentDir, "blog-template.html")
);

const libraryTemplate = read(
  path.join(componentDir, "blog-library-template.html")
);

const homepageTemplate = read(
  path.join(componentDir, "featured-blog.html")
);

const articles = fs.readdirSync(contentDir)
  .filter(file =>
    file.endsWith(".json") && file !== "config.json"
  )
  .map(file => readJSON(path.join(contentDir, file)))
  .filter(article => article.status === "published");

if (!articles.length) {
  throw new Error("No published blog articles found.");
}

const slugs = new Set();

articles.forEach(article => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug)) {
    throw new Error("Invalid article slug: " + article.slug);
  }

  if (slugs.has(article.slug)) {
    throw new Error("Duplicate article slug: " + article.slug);
  }

  slugs.add(article.slug);

  ["title", "description", "category"].forEach(field => {
    if (typeof article[field] !== "string" ||
        !article[field].trim()) {
      throw new Error(
        article.slug + ": missing " + field
      );
    }
  });

  if (!Array.isArray(article.sections) ||
      !article.sections.length) {
    throw new Error(
      article.slug + ": missing article sections"
    );
  }

  article.sections.forEach(section => {
    if (!section.heading ||
        !Array.isArray(section.paragraphs)) {
      throw new Error(
        article.slug + ": invalid article section"
      );
    }
  });

  if (article.datePublished &&
      !validDate(article.datePublished)) {
    throw new Error(
      article.slug + ": invalid publication date"
    );
  }

  if (article.dateModified &&
      !validDate(article.dateModified)) {
    throw new Error(
      article.slug + ": invalid modification date"
    );
  }

  article.author =
    article.author || config.defaultAuthor;

  article.url = "/blog/" + article.slug;
  article.canonical = siteUrl + article.url;
});

articles.sort((a, b) =>
  (b.datePublished || "").localeCompare(
    a.datePublished || ""
  ) || a.slug.localeCompare(b.slug)
);

const featured = articles.find(
  article => article.slug === config.featuredSlug
);

if (!featured) {
  throw new Error(
    "Featured article not found: " + config.featuredSlug
  );
}

const recent = articles
  .filter(article => article.slug !== featured.slug)
  .slice(0, config.homepageRecentCount ?? 2);

function articleBody(article) {
  return article.sections.map(section => {
    const paragraphs = section.paragraphs
      .map(p => "<p>" + escapeHTML(p) + "</p>")
      .join("\n");

    const bullets = Array.isArray(section.bullets)
      ? "<ul>" + section.bullets.map(item =>
          "<li>" + escapeHTML(item) + "</li>"
        ).join("") + "</ul>"
      : "";

    return (
      "<h2>" + escapeHTML(section.heading) + "</h2>\n" +
      paragraphs + "\n" + bullets
    );
  }).join("\n");
}

function relatedLinks(article) {
  const links = article.relatedLinks || [
    { title: "IOP Benefits", url: "/iop-benefits" },
    { title: "Contact Our Team", url: "/contact-us" },
    { title: "Recovery Blog", url: "/blog" }
  ];

  return links.map(link => {
    if (!/^\/(?!\/)[a-zA-Z0-9/_-]*$/.test(link.url)) {
      throw new Error("Invalid related URL: " + link.url);
    }

    return (
      '<li><a href="' + escapeHTML(link.url) + '">' +
      escapeHTML(link.title) + "</a></li>"
    );
  }).join("\n");
}

function articleSchema(article) {
  const data = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: article.title,
    description: article.description,
    url: article.canonical,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": article.canonical
    },
    author: {
      "@type": "Organization",
      name: article.author,
      url: siteUrl
    },
    publisher: {
      "@type": "Organization",
      name: config.siteName,
      url: siteUrl
    },
    articleSection: article.category,
    image: siteUrl +
      "/__static/images/og/dmh-iop-og-image.png",
    inLanguage: "en-US",
    isPartOf: {
      "@type": "Blog",
      name: config.blogTitle,
      url: siteUrl + "/blog"
    }
  };

  if (article.datePublished) {
    data.datePublished = article.datePublished;
  }

  if (article.dateModified) {
    data.dateModified = article.dateModified;
  }

  return schemaJSON(data);
}

function libraryCard(article) {
  return `
    <article class="blog-card"
      data-category="${escapeHTML(article.category)}">

      <span class="blog-category">
        ${escapeHTML(article.category)}
      </span>

      <h3>
        <a href="${escapeHTML(article.url)}">
          ${escapeHTML(article.title)}
        </a>
      </h3>

      <div class="blog-meta">
        ${escapeHTML(article.author)}
        ${article.datePublished
          ? " | " + escapeHTML(displayDate(article.datePublished))
          : ""}
      </div>

      <p>${escapeHTML(article.description)}</p>

      <a class="read-article"
         href="${escapeHTML(article.url)}"
         aria-label="Read ${escapeHTML(article.title)}">
        Read article &rarr;
      </a>

    </article>`;
}

function featuredLibraryCard(article) {
  return `
    <article class="featured-card">

      <span class="blog-eyebrow">
        Featured Recovery Article
      </span>

      <h2>${escapeHTML(article.title)}</h2>

      <p>${escapeHTML(article.description)}</p>

      <a class="blog-button blog-button-gold"
         href="${escapeHTML(article.url)}">
        Read Featured Article
      </a>

    </article>`;
}

function homepageCard(article, isFeatured) {
  return `
    <article class="dmh-blog-card${isFeatured
      ? " is-featured"
      : ""}">

      <span class="dmh-blog-label">
        ${isFeatured
          ? "Featured Article"
          : escapeHTML(article.category)}
      </span>

      <h3>
        <a href="${escapeHTML(article.url)}">
          ${escapeHTML(article.title)}
        </a>
      </h3>

      <p>${escapeHTML(article.description)}</p>

      <a class="dmh-blog-read"
         href="${escapeHTML(article.url)}"
         aria-label="Read ${escapeHTML(article.title)}">
        Read article &rarr;
      </a>

    </article>`;
}

// Prepare individual article pages.

const generatedPages = articles.map(article => ({
  file: path.join(outputDir, article.slug + ".html"),
  html: render(articleTemplate, {
    TITLE: escapeHTML(article.title),
    DESCRIPTION: escapeHTML(article.description),
    AUTHOR: escapeHTML(article.author),
    CANONICAL: escapeHTML(article.canonical),
    CATEGORY: escapeHTML(article.category),
    DATE_DISPLAY: article.datePublished
      ? " | " + escapeHTML(displayDate(article.datePublished))
      : "",
    ARTICLE_CONTENT: articleBody(article),
    RELATED_LINKS: relatedLinks(article),
    SCHEMA: articleSchema(article)
  })
}));

// Prepare main blog library.

const categories = [...new Set(
  articles.map(article => article.category)
)].sort();

const librarySchema = {
  "@context": "https://schema.org",
  "@type": "Blog",
  name: config.blogTitle,
  url: siteUrl + "/blog",
  publisher: {
    "@type": "Organization",
    name: config.siteName,
    url: siteUrl
  },
  blogPost: articles.map(article => ({
    "@type": "BlogPosting",
    headline: article.title,
    description: article.description,
    url: article.canonical
  }))
};

const libraryHTML = render(libraryTemplate, {
  SCHEMA: schemaJSON(librarySchema),
  FEATURED_ARTICLE: featuredLibraryCard(featured),
  CATEGORY_OPTIONS: categories.map(category =>
    '<option value="' + escapeHTML(category) + '">' +
    escapeHTML(category) + "</option>"
  ).join("\n"),
  ARTICLE_CARDS: articles.map(libraryCard).join("\n")
});

// Prepare homepage featured section.

const homepageSection = render(homepageTemplate, {
  FEATURED_CARD: homepageCard(featured, true),
  RECENT_CARDS: recent.map(article =>
    homepageCard(article, false)
  ).join("\n")
});

const homepageFile = path.join(root, "index.html");

let homepage = read(homepageFile);

const startMarker = "<!-- DMH-BLOG-START -->";
const endMarker = "<!-- DMH-BLOG-END -->";

const homepageBlock =
  startMarker + "\n" +
  homepageSection + "\n" +
  endMarker;

const start = homepage.indexOf(startMarker);
const end = homepage.indexOf(endMarker);

if (start !== -1 && end > start) {
  homepage =
    homepage.slice(0, start) +
    homepageBlock +
    homepage.slice(end + endMarker.length);
} else if (start === -1 && end === -1) {
  const insertionPoint = '<section class="final-cta">';

  if (!homepage.includes(insertionPoint)) {
    throw new Error(
      "Homepage insertion point not found. Build stopped."
    );
  }

  homepage = homepage.replace(
    insertionPoint,
    homepageBlock + "\n\n" + insertionPoint
  );
} else {
  throw new Error("Invalid homepage blog markers.");
}

// Prepare sitemap without duplicating article URLs.

const sitemapFile = path.join(root, "sitemap.xml");

let sitemap = read(sitemapFile);

if (!sitemap.includes("</urlset>")) {
  throw new Error("Invalid sitemap.xml");
}

sitemap = sitemap.replace(
  /<url\b[^>]*>[\s\S]*?<\/url>/g,
  block => {
    const match = block.match(/<loc>(.*?)<\/loc>/);

    if (!match) return block;

    const location = match[1].trim();

    if (location.startsWith(siteUrl + "/blog/")) {
      return "";
    }

    return block;
  }
);

const sitemapEntries = articles.map(article => {
  const modified =
    article.dateModified || article.datePublished;

  return `
  <url>
    <loc>${escapeHTML(article.canonical)}</loc>
    ${modified
      ? "<lastmod>" + modified + "</lastmod>"
      : ""}
  </url>`;
}).join("\n");

sitemap = sitemap.replace(
  "</urlset>",
  sitemapEntries + "\n</urlset>"
);

// Prepare clean article URL redirects.

const redirectsFile = path.join(root, "_redirects");

let redirects = fs.existsSync(redirectsFile)
  ? read(redirectsFile)
  : "";

redirects = redirects.replace(
  /# DMH-BLOG-REDIRECTS-START[\s\S]*?# DMH-BLOG-REDIRECTS-END/g,
  ""
);

const blogRedirects = [
  "# DMH-BLOG-REDIRECTS-START",
  ...articles.flatMap(article => [
    article.url + ".html " + article.url + " 301!",
    article.url + "/ " + article.url + " 301!",
    article.url + " " + article.url + ".html 200"
  ]),
  "# DMH-BLOG-REDIRECTS-END"
].join("\n");

redirects = redirects.trimEnd() +
  "\n\n" + blogRedirects + "\n";

// Write output only after preparation succeeds.

generatedPages.forEach(page => {
  write(page.file, page.html);
});

write(path.join(root, "blog.html"), libraryHTML);
write(homepageFile, homepage);
write(sitemapFile, sitemap);
write(redirectsFile, redirects);

console.log("-----------------------------------");
console.log("DMHIOP automated blog build complete");
console.log("Published articles: " + articles.length);
console.log("Featured article: " + featured.title);
console.log("Homepage articles: " + (recent.length + 1));
console.log("Blog library updated.");
console.log("Homepage updated.");
console.log("Sitemap updated.");
console.log("Article redirects updated.");
console.log("-----------------------------------");
