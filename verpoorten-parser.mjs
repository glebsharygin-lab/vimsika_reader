// Layout adapter for the Strasbourg digital edition (ISBN 978-2-494259-55-3).
const FIRST_PAGE = 44;
const LAST_PAGE = 756;
const PDF_PAGES = 762;
export const EDITION_SHA256 = "dbb7c185a67d98aa1a6c264ea35dd9a1a20634be6a37e027229cc0ec87a362c8";
const COLUMNS = [[56.664, 309], [315.67, 561]];

function positionedRows(items, margin, rightEdge) {
  const words = items.filter((item) => {
    if (!item.str?.trim()) return false;
    const [, , , , x, y] = item.transform;
    return x >= margin - 0.6 && x < rightEdge && y > 65 && y < 805;
  }).map((item) => {
    const [, , , , x, y] = item.transform;
    return { text: item.str, x, y, width: item.width, height: item.height };
  });

  const rows = [];
  const normalSize = words.filter((word) => word.height >= 8.5);
  for (const word of normalSize.sort((a, b) => b.y - a.y)) {
    let row = rows.at(-1);
    if (!row || row.y - word.y > 1.6) {
      row = { y: word.y, words: [] };
      rows.push(row);
    }
    row.words.push(word);
  }
  for (const word of words.filter((piece) => piece.height < 8.5)) {
    const row = rows
      .filter((candidate) => Math.abs(candidate.y - word.y) < 5.6)
      .sort((a, b) => Math.abs(a.y - word.y) - Math.abs(b.y - word.y))[0];
    if (row) row.words.push(word);
    else rows.push({ y: word.y, words: [word] });
  }

  return rows.sort((a, b) => b.y - a.y).map((row) => {
    const line = row.words.sort((a, b) => a.x - b.x);
    let text = line[0].text;
    for (let i = 1; i < line.length; i++) {
      const word = line[i];
      const prior = line[i - 1];
      const gap = word.x - (prior.x + prior.width);
      text += (gap > 1.5 && !/\s$/u.test(text) ? " " : "") + word.text;
    }
    return {
      x: line[0].x,
      y: row.y,
      text: text.normalize("NFC").trim(),
      atHeadingMargin: Math.abs(line[0].x - margin) < 0.45,
    };
  });
}

export async function readVerpoorten(pdf, report = () => {}) {
  if (pdf.numPages !== PDF_PAGES) throw Error("This PDF has different pagination.");
  const entries = [];
  let entry;
  for (let pageNumber = FIRST_PAGE; pageNumber <= LAST_PAGE; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const { items } = await page.getTextContent();
    for (const [margin, right] of COLUMNS) {
      for (const row of positionedRows(items, margin, right)) {
        // One printed headword wraps at the same left margin.
        if (pageNumber === 298 && row.atHeadingMargin && /^liams\)/u.test(row.text) && entry) {
          entry.headword += " " + row.text;
          continue;
        }
        // These two lists are subsections of BHĀVANĀ, not headwords.
        if (row.atHeadingMargin && !/^Liste des traductions (?:françaises|anglaises)\s*:/u.test(row.text)) {
          entry = { headword: row.text, page: pageNumber, endPage: pageNumber, lines: [] };
          entries.push(entry);
          continue;
        }
        if (entry) {
          entry.lines.push(row.text);
          entry.endPage = pageNumber;
        }
      }
    }
    page.cleanup();
    if (pageNumber % 12 === 0 || pageNumber === LAST_PAGE) {
      report(pageNumber - FIRST_PAGE + 1, LAST_PAGE - FIRST_PAGE + 1);
    }
  }

  if (entries.length !== 8708) throw Error("The dictionary could not be segmented completely.");
  return entries.map(({ lines, ...entry }) => ({ ...entry, text: lines.join("\n") }));
}
