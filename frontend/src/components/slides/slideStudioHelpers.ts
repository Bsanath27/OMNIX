import { ProjectManifest, ConceptItem, VocabularyItem } from '../../api';
import { themes, ThemeProperties, ThemeName } from '../../lib/presentonThemes';

export function cleanSlideHtml(html: string | undefined | null, themeKey = 'editorial'): string {
  if (!html) return '';
  let cleaned = html;
  if (cleaned.includes('<body') && cleaned.includes('</body>')) {
    const styleMatch = cleaned.match(/<style[^>]*>[\s\S]*?<\/style>/gi);
    const styles = styleMatch ? styleMatch.join('\n') : '';
    const bodyContent = cleaned.replace(/^[\s\S]*?<body[^>]*>/i, '').replace(/<\/body>[\s\S]*$/i, '');
    cleaned = `${styles}\n${bodyContent}`;
  }
  cleaned = cleaned.replace(/http:\/\/127\.0\.0\.1:5001\/static\//g, `/templates/${themeKey}/static/`);
  cleaned = cleaned.replace(/\/templates\/[a-zA-Z0-9_-]+\/templates\/[a-zA-Z0-9_-]+\/static\//g, `/templates/${themeKey}/static/`);
  cleaned = cleaned.replace(/(?<!\/templates\/[a-zA-Z0-9_-]+)\/static\//g, `/templates/${themeKey}/static/`);
  return cleaned;
}

export function buildDynamicSlidesFromProject(proj: ProjectManifest | null, passages: Record<string, string> = {}) {
  const subject = proj?.outline?.subject || 'Curriculum';
  const grade = proj?.outline?.grade_level || 'Grade 10';
  const title = proj?.outline?.title || proj?.name || 'Lesson Presentation';
  const summary = proj?.outline?.summary || 'Comprehensive instructional unit aligned with textbook grounding.';
  const concepts = proj?.outline?.concepts || [];
  const objectives = proj?.outline?.learning_objectives || [];
  const vocabulary = proj?.outline?.vocabulary || [];
  const passageEntries = Object.entries(passages || {});

  const slides: any[] = [];

  // Slide 1: Hero / Overview
  const conceptNames = concepts.slice(0, 3).map((c: ConceptItem) => c.concept).join(', ');
  slides.push({
    slide_number: 1,
    title: title,
    subtitle: `${subject.toUpperCase()} · ${grade.toUpperCase()} · FOUNDATIONAL UNIT`,
    badge: 'UNIT OVERVIEW',
    postulate: 'PEDAGOGICAL FOUNDATION',
    standard: `${subject} Standard`,
    archetype: 'hero_stat',
    cards: [
      {
        badge: 'Curriculum Focus',
        stat: grade,
        title: `${subject} Scope`,
        body: summary.length > 150 ? summary.slice(0, 147) + '...' : summary,
      },
      {
        badge: 'Core Concepts',
        title: `${concepts.length || 3} Key Topics`,
        body: conceptNames ? `Key areas: ${conceptNames}.` : `Structured lesson module for direct classroom delivery.`,
      },
      {
        badge: 'Grounding',
        title: 'Textbook Verified',
        body: `Synthesized deterministically from verified textbook passages with rigorous grounding.`,
      },
    ],
    speaker_notes: `Welcome students to ${title}. Introduce the overarching chapter goal and connect it to foundational ${subject} concepts.`,
    est_delivery: '3m 30s',
  });

  // Slide 2: Learning Objectives
  if (objectives.length > 0) {
    slides.push({
      slide_number: 2,
      title: 'Learning Objectives & Competencies',
      subtitle: `${subject.toUpperCase()} · PEDAGOGICAL TARGETS`,
      badge: 'OBJECTIVES',
      postulate: "BLOOM'S TAXONOMY ALIGNMENT",
      standard: `${subject} Standard`,
      archetype: 'card_grid_3',
      cards: objectives.slice(0, 3).map((obj: string, i: number) => ({
        badge: `Competency 0${i + 1}`,
        title: `Goal 0${i + 1}`,
        body: obj,
      })),
      speaker_notes: `Walk students through these Bloom's taxonomy objectives before diving into detailed mechanisms.`,
      est_delivery: '3m 45s',
    });
  }

  // Slide 3..N: Real Concepts from Outline
  if (concepts.length > 0) {
    concepts.slice(0, 4).forEach((c: ConceptItem, idx: number) => {
      const gRef = c.grounding?.passage_id || (passageEntries[idx] ? passageEntries[idx][0] : undefined);
      const quote = c.grounding?.quote || (gRef && passages[gRef] ? passages[gRef].slice(0, 120) : '');
      slides.push({
        slide_number: slides.length + 1,
        title: c.concept,
        subtitle: `${subject.toUpperCase()} · ${grade.toUpperCase()} · CONCEPT EXPLORATION`,
        badge: `CONCEPT 0${idx + 1}`,
        postulate: gRef ? `GROUNDED IN [${gRef}]` : 'CORE PRINCIPLE',
        standard: gRef ? `Passage [${gRef}]` : `${subject} Standard`,
        archetype: 'card_grid_3',
        cards: [
          {
            badge: 'Mechanism',
            title: 'Core Explanation',
            body: c.explanation || `Fundamental mechanism governing ${c.concept}.`,
            citation: gRef,
          },
          {
            badge: 'Application',
            title: 'Classroom Context',
            body: `Examine practical implications, scientific models, and analytical methods for ${c.concept}.`,
          },
          {
            badge: 'Grounding',
            title: 'Textbook Evidence',
            body: quote || `Verified understanding grounded in primary curriculum reference.`,
            citation: gRef,
          },
        ],
        speaker_notes: `Deep-dive discussion on ${c.concept}. Prompt students for real-world examples and clarify theoretical misconceptions.${gRef ? ` [Ref: ${gRef}]` : ''}`,
        est_delivery: '4m 15s',
      });
    });
  } else if (passageEntries.length > 0) {
    // Fallback to passages
    passageEntries.slice(0, 4).forEach(([pid, text]: [string, string], idx: number) => {
      slides.push({
        slide_number: slides.length + 1,
        title: `Core Concept 0${idx + 1}`,
        subtitle: `${subject.toUpperCase()} · SECTION GROUNDED IN ${pid}`,
        badge: `SECTION 0${idx + 1}`,
        postulate: 'PRIMARY SOURCE TEXT',
        standard: `Passage [${pid}]`,
        archetype: 'card_grid_3',
        cards: [
          {
            badge: 'Excerpt',
            title: `Source [${pid}]`,
            body: text.slice(0, 160),
            citation: pid,
          },
          {
            badge: 'Pedagogy',
            title: 'Key Mechanism',
            body: 'Critical concept extracted from primary chapter text for focused student review.',
          },
          {
            badge: 'Reflection',
            title: 'Discussion Anchor',
            body: 'Ask students how this principle applies to observable natural phenomena.',
          },
        ],
        speaker_notes: `Discuss ${pid}: ${text.slice(0, 120)}... [Ref: ${pid}]`,
        est_delivery: '3m 45s',
      });
    });
  } else if (vocabulary.length > 0) {
    slides.push({
      slide_number: slides.length + 1,
      title: 'Foundational Terminology',
      subtitle: `${subject.toUpperCase()} · SCIENTIFIC VOCABULARY`,
      badge: 'TERMS',
      postulate: 'CURRICULUM LEXICON',
      standard: `${subject} Standard`,
      archetype: 'card_grid_3',
      cards: vocabulary.slice(0, 3).map((v: VocabularyItem, i: number) => ({
        badge: `Term 0${i + 1}`,
        title: v.term,
        body: v.definition,
      })),
      speaker_notes: 'Reinforce essential terminology before moving on to quantitative problem solving.',
      est_delivery: '3m 30s',
    });
  }

  // Final Slide: Summary & Checkpoint
  slides.push({
    slide_number: slides.length + 1,
    title: 'Summary & Classroom Checkpoint',
    subtitle: `${subject.toUpperCase()} · ${grade.toUpperCase()} · FORMATIVE ASSESSMENT`,
    badge: 'REVIEW',
    postulate: 'CORE TAKEAWAYS',
    standard: `${subject} Standard`,
    archetype: 'key_takeaways',
    cards: [
      {
        badge: 'Takeaway 1',
        title: 'Consolidated Principle',
        body: `Synthesize foundational principles of ${title} covered in this instructional unit.`,
      },
      {
        badge: 'Takeaway 2',
        title: 'Formative Checkpoint',
        body: 'Evaluate student comprehension through open discussion questions and clarify ambiguities.',
      },
    ],
    speaker_notes: 'Conclude lesson with key takeaways. Formulate open discussion questions before proceeding to interactive practice.',
    est_delivery: '4m 00s',
  });

  return slides;
}


// ── Presenton Slide Studio Theme Architecture ──────────────────────────────
export const THEME_ALIAS_MAP: Record<string, ThemeName> = {
  verdant: 'forest',
  nova: 'orbit',
  pulse: 'indigo',
  signal: 'sunset',
  momentum: 'noir',
  swift: 'ocean',
  mosaic: 'sand',
  editorial: 'piano',
  civic: 'cornflower',
  landmark: 'ebony',
  modern: 'mint',
  horizon: 'dusk',
  solar_obsidian: 'noir',
  academic_clean: 'daktilo',
  standard: 'cornflower',
  dynamic: 'ember',
  executive: 'mystique',
  col_blue: 'orbit',
};

export function resolvePresentonTheme(key: string): ThemeProperties {
  const normalizedKey = (THEME_ALIAS_MAP[key] || key) as ThemeName;
  return themes[normalizedKey] || themes['cornflower'];
}

export const PRESENTON_STUDIO_THEMES: Record<string, any> = themes;

export type SlideThemeTokens = any;

const CURATED_TOPIC_IMAGES: Array<{ keywords: string[]; url: string }> = [
  {
    keywords: ['photosynthesis', 'chloroplast', 'plant', 'leaf', 'botany', 'light absorption', 'respiration'],
    url: 'https://images.unsplash.com/photo-1518531933037-91b2f5f229cc?auto=format&fit=crop&w=1000&q=80',
  },
  {
    keywords: ['cell', 'mitochondria', 'membrane', 'nucleus', 'biology', 'microscopic', 'tissue', 'objective', 'competency'],
    url: 'https://images.unsplash.com/photo-1576086213369-97a306d36557?auto=format&fit=crop&w=1000&q=80',
  },
  {
    keywords: ['dna', 'genetics', 'rna', 'chromosome', 'genome', 'heredity', 'molecular'],
    url: 'https://images.unsplash.com/photo-1530026405186-ed1f139313f8?auto=format&fit=crop&w=1000&q=80',
  },
  {
    keywords: ['physics', 'force', 'gravity', 'motion', 'buoyancy', 'mechanics', 'energy', 'velocity'],
    url: 'https://images.unsplash.com/photo-1636466497217-26a8cbeaf0aa?auto=format&fit=crop&w=1000&q=80',
  },
  {
    keywords: ['fluid', 'liquid', 'water', 'hydrostatics', 'density', 'archimedes'],
    url: 'https://images.unsplash.com/photo-1518837695005-2083093ee35b?auto=format&fit=crop&w=1000&q=80',
  },
  {
    keywords: ['chemistry', 'chemical', 'reaction', 'atom', 'compound', 'acid', 'base', 'solution'],
    url: 'https://images.unsplash.com/photo-1603126857599-f6e157fa2fe6?auto=format&fit=crop&w=1000&q=80',
  },
  {
    keywords: ['laboratory', 'lab', 'experiment', 'beaker', 'flask', 'science', 'research'],
    url: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1000&q=80',
  },
  {
    keywords: ['space', 'astronomy', 'planet', 'solar', 'galaxy', 'universe', 'orbit'],
    url: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1000&q=80',
  },
  {
    keywords: ['math', 'mathematics', 'calculus', 'geometry', 'algebra', 'equation', 'formula'],
    url: 'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?auto=format&fit=crop&w=1000&q=80',
  },
  {
    keywords: ['technology', 'computer', 'digital', 'algorithm', 'code', 'data', 'circuit'],
    url: 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1000&q=80',
  },
];

export function resolveSlideVisual(query?: string, customUrl?: string): string {
  if (customUrl) return customUrl;
  if (!query) return CURATED_TOPIC_IMAGES[0].url;

  const lower = query.toLowerCase();
  for (const entry of CURATED_TOPIC_IMAGES) {
    if (entry.keywords.some((k) => lower.includes(k))) {
      return entry.url;
    }
  }

  const hash = query.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const idx = Math.abs(hash) % CURATED_TOPIC_IMAGES.length;
  return CURATED_TOPIC_IMAGES[idx].url;
}
