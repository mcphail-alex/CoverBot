import AdmZip from 'adm-zip';
import {
  DOMParser,
  onErrorStopParsing,
  XMLSerializer,
  type Document,
  type Element,
} from '@xmldom/xmldom';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML = 'http://www.w3.org/XML/1998/namespace';
const DOCUMENT = 'word/document.xml';
const PROJECTS =
  /^(?:(?:selected )?open[ -]source(?: projects| contributions)?|(?:selected |personal )?projects)$/i;
const EXPERIENCE = /^(?:(?:professional|work|relevant) )?experience$/i;
const OTHER_SECTION =
  /^(?:education|skills|technical skills|certifications|awards|summary|publications|volunteering)$/i;
const MARKER = /^([•●▪◦‣–-]\s+)/u;

type Slot = {
  paragraph: Element;
  continuations: Element[];
  marker: string;
  text: string;
};
type TemplateGroup = {
  info: ResumeTemplateGroup;
  slots: Slot[];
  projectSurroundings: Element[];
};
export type ResumeTemplateGroup = {
  id: string;
  heading: string;
  optional: boolean;
  bullets: string[];
};

export const PREFERRED_JOB_BULLETS = 2;

export function resumeBulletCapacity({
  bullets,
  optional,
}: ResumeTemplateGroup): number {
  return optional
    ? bullets.length
    : Math.max(bullets.length, PREFERRED_JOB_BULLETS);
}

function elements(node: Element, name: string): Element[] {
  return Array.from(node.getElementsByTagNameNS(WORD, name));
}

function wordAttr(node: Element | undefined, name: string) {
  return node?.getAttributeNS(WORD, name) ?? '';
}

function paragraphStyle(paragraph: Element) {
  return wordAttr(elements(paragraph, 'pStyle')[0], 'val');
}

function projectHeadingOutlier(paragraphs: Element[]) {
  const alignments = new Map<string, number>();
  const values = new Map<Element, string>();
  const indents = new Map<Element, Element>();
  for (const paragraph of paragraphs) {
    const indent = elements(paragraph, 'ind')[0];
    if (!indent) continue;
    const position = wordAttr(indent, 'start') || wordAttr(indent, 'left');
    if (!position) continue;
    indents.set(paragraph, indent);
    values.set(paragraph, position);
    alignments.set(position, (alignments.get(position) ?? 0) + 1);
  }
  // Only repair a single outlier in an otherwise consistent set. Leave
  // intentional mixed layouts (and headings without explicit indents) alone.
  if (values.size !== paragraphs.length || values.size < 3) return;
  const common = [...alignments].find(([, count]) => count === values.size - 1);
  if (!common) return;
  const outlier = [...values].find(([, key]) => key !== common[0]);
  if (!outlier) return;
  const paragraph = outlier[0];
  const attribute = wordAttr(indents.get(paragraph), 'start')
    ? 'start'
    : 'left';
  return { paragraph, attribute, position: common[0] };
}

function findProjectHeadingCorrections(groups: TemplateGroup[]) {
  const headings = new Map<string, Element[]>();
  for (const group of groups) {
    const heading = group.projectSurroundings.find(
      (p) =>
        /^Heading[2-9]$/i.test(paragraphStyle(p)) &&
        inlineContent(p).some(
          (node) => node.localName === 't' && node.textContent?.trim(),
        ),
    );
    if (!heading) continue;
    const style = paragraphStyle(heading);
    const siblings = headings.get(style) ?? [];
    siblings.push(heading);
    headings.set(style, siblings);
  }
  return [...headings.values()].flatMap((siblings) => {
    const correction = projectHeadingOutlier(siblings);
    return correction ? [correction] : [];
  });
}

function isBulletContinuation(slot: Slot, paragraph: Element): boolean {
  if (slot.paragraph.parentNode !== paragraph.parentNode) return false;
  const firstIndent = elements(slot.paragraph, 'ind')[0];
  const nextIndent = elements(paragraph, 'ind')[0];
  if (
    !firstIndent ||
    !nextIndent ||
    paragraphStyle(slot.paragraph) !== paragraphStyle(paragraph)
  )
    return false;
  const left = (indent: Element) =>
    indent.getAttributeNS(WORD, 'start') ?? indent.getAttributeNS(WORD, 'left');
  // Some Word exports wrap the rest of a bullet into an unnumbered paragraph
  // at the same text indent. Do not rank or drop that continuation separately.
  return (
    Boolean(left(firstIndent) && firstIndent.getAttributeNS(WORD, 'hanging')) &&
    left(firstIndent) === left(nextIndent) &&
    firstIndent.getAttributeNS(WORD, 'right') ===
      nextIndent.getAttributeNS(WORD, 'right') &&
    !nextIndent.getAttributeNS(WORD, 'hanging')
  );
}

function inlineControl(node: Element): string | undefined {
  if (node.parentNode?.localName !== 'r') return;
  switch (node.localName) {
    case 'br': {
      const type = node.getAttributeNS(WORD, 'type');
      return !type || type === 'textWrapping' ? '\n' : undefined;
    }
    case 'cr':
      return '\n';
    case 'tab':
      return '\t';
    case 'noBreakHyphen':
      return '\u2011';
    case 'softHyphen':
      return '\u00ad';
  }
}

function inlineContent(paragraph: Element): Element[] {
  return elements(paragraph, '*').filter(
    (node) => node.localName === 't' || inlineControl(node) !== undefined,
  );
}

function replaceBulletText(doc: Document, paragraph: Element, text: string) {
  const content = inlineContent(paragraph);
  const first = content.find((node) => node.localName === 't')!;
  const parent = first.parentNode!;
  const anchor = first.nextSibling;
  const [start, ...parts] = text.split(/(\r\n|[\r\n\t])/u);
  first.textContent = start;
  first.setAttributeNS(XML, 'xml:space', 'preserve');
  for (const part of parts) {
    if (!part) continue;
    const name = part === '\t' ? 'tab' : /[\r\n]/u.test(part) ? 'br' : 't';
    const node = doc.createElementNS(
      WORD,
      first.prefix ? `${first.prefix}:${name}` : name,
    );
    if (name === 't') {
      node.textContent = part;
      node.setAttributeNS(XML, 'xml:space', 'preserve');
    }
    parent.insertBefore(node, anchor);
  }
  for (const old of content) {
    if (old === first) continue;
    if (old.localName === 't') old.textContent = '';
    else old.parentNode?.removeChild(old);
  }
}

/**
 * Fill the bullet slots in a single-column resume template, reusing a job's
 * existing bullet paragraph style if more slots are needed.
 * The package, headings, styles, page settings and surviving paragraph/run
 * properties remain those of the original DOCX.
 */
export function readResumeTemplate(bytes: Buffer) {
  const zip = new AdmZip(bytes);
  const source = zip.readAsText(DOCUMENT);
  if (!source) throw new Error('The resume template must be a DOCX file');

  const doc = new DOMParser({ onError: onErrorStopParsing }).parseFromString(
    source,
    'application/xml',
  );
  const body = doc.getElementsByTagNameNS(WORD, 'body').item(0);
  if (!body) throw new Error('The DOCX template has no document body');

  const sections: { paragraphs: Element[]; groups: string[] }[] = [];
  const groups: TemplateGroup[] = [];
  let projectSection: (typeof sections)[number] | undefined;
  let group: (typeof groups)[number] | undefined;
  let projectPrefix: Element[] = [];
  let headings: string[] = [];
  let inExperience = true;

  for (const paragraph of elements(body, 'p')) {
    const content = inlineContent(paragraph)
      .map((node) =>
        node.localName === 't' ? node.textContent : inlineControl(node),
      )
      .join('')
      .trim();
    const marker = content.match(MARKER)?.[1] ?? '';
    const text = content.slice(marker.length).trim();
    const lastSlot = group?.slots.at(-1);
    if (text && (marker || elements(paragraph, 'numPr').length)) {
      if (!inExperience && !projectSection) continue;
      if (
        !group ||
        group.slots.at(-1)?.paragraph.parentNode !== paragraph.parentNode
      ) {
        group = {
          info: {
            id: `group-${groups.length + 1}`,
            heading: headings.slice(-3).join(' | '),
            optional: Boolean(projectSection),
            bullets: [],
          },
          slots: [],
          projectSurroundings: projectSection ? projectPrefix : [],
        };
        projectPrefix = [];
        groups.push(group);
        projectSection?.groups.push(group.info.id);
      }
      if (!group.info.heading)
        throw new Error('Add a heading above each group of resume bullets');
      group.slots.push({ paragraph, continuations: [], marker, text });
      group.info.bullets.push(text);
      headings = [];
    } else if (
      text &&
      group &&
      lastSlot &&
      isBulletContinuation(lastSlot, paragraph)
    ) {
      lastSlot.continuations.push(paragraph);
      lastSlot.text += `\n${text}`;
      group.info.bullets[group.info.bullets.length - 1] = lastSlot.text;
    } else if (text) {
      group = undefined;
      const sectionHeading = text.replace(/:$/, '').trim();
      const style = paragraphStyle(paragraph);
      if (PROJECTS.test(sectionHeading)) {
        projectSection = { paragraphs: [], groups: [] };
        sections.push(projectSection);
        projectPrefix = [];
        headings = [];
      } else if (
        EXPERIENCE.test(sectionHeading) ||
        OTHER_SECTION.test(sectionHeading) ||
        /^Heading1$/i.test(style)
      ) {
        projectSection = undefined;
        projectPrefix = [];
        inExperience = EXPERIENCE.test(sectionHeading);
        headings = [];
      } else if (projectSection) {
        projectPrefix.push(paragraph);
      }
      headings.push(text);
    } else if (projectSection) {
      (group?.projectSurroundings ?? projectPrefix).push(paragraph);
    }

    projectSection?.paragraphs.push(paragraph);
  }

  if (!groups.some(({ info }) => !info.optional)) {
    throw new Error('No job bullet lists were found in the DOCX template');
  }
  const indentCorrections = sections.flatMap(({ groups: ids }) => [
    ...findProjectHeadingCorrections(
      groups.filter(({ info }) => ids.includes(info.id)),
    ),
  ]);
  return {
    groups: groups.map(({ info }) => info),
    render(selection: ReadonlyMap<string, readonly string[]>): Buffer {
      const output = doc.cloneNode(true) as Document;
      const originals = elements(body, 'p');
      const cloned = Array.from(
        output
          .getElementsByTagNameNS(WORD, 'body')[0]
          .getElementsByTagNameNS(WORD, 'p'),
      );
      const clones = new Map(
        originals.map((paragraph, i) => [paragraph, cloned[i]]),
      );
      for (const { paragraph, attribute, position } of indentCorrections) {
        const current = elements(clones.get(paragraph)!, 'ind')[0];
        current.setAttributeNS(
          WORD,
          `${current.prefix ?? 'w'}:${attribute}`,
          position,
        );
      }
      const remove = (original: Element) => {
        const paragraph = clones.get(original)!;
        paragraph.parentNode?.removeChild(paragraph);
      };
      for (const { info, slots, projectSurroundings } of groups) {
        const bullets = selection.get(info.id) ?? [];
        if (info.optional && bullets.length > slots.length) {
          throw new Error(`Too many bullets selected for ${info.heading}`);
        }
        if (info.optional && !bullets.length)
          projectSurroundings.forEach(remove);
        for (const [i, slot] of slots.entries()) {
          const paragraph = clones.get(slot.paragraph)!;
          const selected = bullets[i];
          if (selected !== slot.text) slot.continuations.forEach(remove);
          if (!selected) {
            paragraph.parentNode?.removeChild(paragraph);
          } else if (selected !== slot.text) {
            // Keep the paragraph styling and existing runs. Use the first
            // text run's font for the replacement (not a newly created style).
            replaceBulletText(output, paragraph, slot.marker + selected);
          }
        }
        if (bullets.length > slots.length) {
          const lastSlot = slots.at(-1)!;
          let previous = clones.get(lastSlot.paragraph)!;
          if (
            bullets[slots.length - 1] === lastSlot.text &&
            lastSlot.continuations.length
          ) {
            previous = clones.get(lastSlot.continuations.at(-1)!)!;
          }
          for (const text of bullets.slice(slots.length)) {
            const extra = output.importNode(
              lastSlot.paragraph,
              true,
            ) as Element;
            replaceBulletText(output, extra, lastSlot.marker + text);
            previous.parentNode!.insertBefore(extra, previous.nextSibling);
            previous = extra;
          }
        }
      }
      for (const section of sections) {
        if (
          section.groups.length &&
          section.groups.every((id) => !selection.get(id)?.length)
        ) {
          section.paragraphs.forEach(remove);
        }
      }
      zip.updateFile(
        DOCUMENT,
        Buffer.from(new XMLSerializer().serializeToString(output)),
      );
      return zip.toBuffer();
    },
  };
}
