/**
 * Language detection layer for BOLO AI.
 *
 * Detects Devanagari Nepali, Romanized Nepali, English, and mixed Nepali-English
 * (Nepglish). Preserves user intent and original language. Never uses simplistic
 * script detection as the only classifier.
 */

const DEVANAGARI_RANGE = /[\u0900-\u097F]/
const HAS_DEVANAGARI = DEVANAGARI_RANGE

// Common Romanized Nepali words and patterns (not exhaustive, used as signals)
const ROMANIZED_NEPALI_WORDS = new Set([
  'namaste', 'dhanyabad', 'subha', 'prabhat', 'bihan', 'beli', 'ghar', 'ghar', 'gharu',
  'kahan', 'kahile', 'kasto', 'kina', 'ke', 'kasari', 'kun', 'ko', 'ka', 'ki', 'ko',
  'pauchu', 'paucha', 'pauchau', 'pauchan', 'huncha', 'hunchau', 'hunchhan', 'hola',
  'bhane', 'tapai', 'timi', 'tapailai', 'timilai', 'malai', 'hami', 'hamilai',
  'yo', 'tyo', 'yes', 'tyes', 'yahan', 'tyahan', 'nay', 'na', 'ho', 'hoina',
  'gayau', 'gayau', 'gayera', 'aayo', 'aaye', 'hudaina', 'naau', 'deu', 'di',
  'khana', 'khai', 'khayera', 'pani', 'bholi', 'bholi', 'aajai', 'hijyo',
  'dherai', 'thore', 'thulo', 'sano', 'ramro', 'naramro', 'sukai', 'sathi',
  'bolo', 'bolnu', 'bolchau', 'bolcha', 'bolchhu', 'bolchhan',
  'nepal', 'nepali', 'kathmandu', 'pokhara', 'bhairahi', 'biratnagar',
  'dai', 'didi', 'bhai', 'bahini', 'bua', 'aama', 'babu', 'hajur',
  'garne', 'garnu', 'garchu', 'garcha', 'garchau', 'garchhan',
  'parne', 'parcha', 'parchu', 'parchha', 'parchhan',
  'sakinchha', 'sakinna', 'sakiyo', 'na sakiyo',
  'chai', 'taj', 'chaiya', 'chiyā', 'khusi', 'dukh', 'majja',
  'bistarai', 'chito', 'ramailo', 'samjhina', 'samjha', 'samjhanu',
  'malai thaha', 'thaha', 'thiyena', 'thiyera', 'thiyo',
  'paise', 'paisa', 'rupaiya', 'bazar', 'dukan', 'paisa',
  'vidyalaya', 'school', 'college', 'hospital', 'daktar',
  'sadak', 'gaadi', 'hataar', 'yata', 'utata',
  'namaste', 'ramro', 'dhanyabaad', 'dhanyabad',
  'bhalo', 'kharab', 'thik', 'thikai', 'sahi', 'galat',
  'auna', 'jaana', 'basnu', 'bitaune', 'bitaune',
  'kukur', 'biralo', 'chara', 'khasi', 'gai', 'bachha',
  'phul', 'paat', 'roop', 'rung', 'ranga',
  'din', 'raat', 'saino', 'bihaan', 'diunso', 'beluka',
  'gham', 'prem', 'maya', 'moh', 'lajja',
  'katha', 'barta', 'khabar', 'samachar', 'lekh',
  'kitab', 'pan', 'kalam', 'khaata', 'sikne', 'padhne',
  'kam', 'byawasay', 'rogar', 'upachar', 'davai',
  'swastha', 'aswastha', 'birog', 'birog hune', 'thikai',
  'tapai le', 'timi le', 'ma le', 'hami le',
  'ke garne', 'kasari garne', 'kahan jane', 'kahile aune',
  'kina nai', 'kai nai', 'yaha', 'tyaha',
  'bolne', 'bolnu', 'bolchau', 'bolcha', 'bolchhu',
  'sunne', 'sunu', 'suncha', 'sunchu',
  'dekhne', 'dekhnu', 'dekhcha', 'dekhchu',
  'khanne', 'khannu', 'khachha', 'khachhu',
  'sutne', 'sutnu', 'sutcha', 'sutchu',
  'uṭhne', 'uthnu', 'uthcha', 'uthchu',
  'jaane', 'janu', 'jaanchha', 'jaanchhu',
  'aane', 'aunu', 'aancha', 'aanchu',
  'bolo', 'bol', 'ai', 'nepali', 'english', 'mishrit',
])

// Romanized Nepali character/phoneme patterns
const ROMANIZED_NEPALI_PATTERNS = [
  /ai|au|ei|ou/,           // common Nepali diphthongs
  /chh|gh|jh|rh|th/,       // aspirated consonants common in Nepali romanization
  /aa|ee|ii|oo|uu/,        // long vowel markers
  /sh/,                    // sha sound
  /ya|ra|la|va|wa/,        // semi-vowels
]

// English stop-words / common English markers
const ENGLISH_MARKERS = new Set([
  'the', 'and', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
  'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might', 'must',
  'can', 'shall', 'a', 'an', 'to', 'of', 'in', 'for', 'on', 'at', 'by', 'with', 'from',
  'as', 'at', 'about', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'between', 'under', 'again', 'further', 'then', 'once', 'here', 'there', 'when',
  'where', 'why', 'how', 'all', 'each', 'few', 'more', 'most', 'other', 'some', 'such',
  'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very', 'just',
  'also', 'now', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'what', 'which', 'who',
  'whom', 'this', 'that', 'these', 'those', 'am', 'is', 'are', 'was', 'were',
  'hello', 'hi', 'hey', 'goodbye', 'bye', 'please', 'thank you', 'thanks',
  'okay', 'ok', 'yes', 'no', 'sure', 'maybe', 'certainly', 'probably',
  'computer', 'internet', 'website', 'app', 'phone', 'mobile', 'email', 'video',
  'image', 'audio', 'text', 'file', 'document', 'data', 'code', 'software',
  'hardware', 'network', 'server', 'cloud', 'database', 'api', 'ui', 'ux',
  'technology', 'science', 'business', 'school', 'college', 'university',
  'student', 'teacher', 'doctor', 'engineer', 'doctor', 'office', 'work',
  'job', 'career', 'money', 'price', 'cost', 'buy', 'sell', 'shop', 'market',
])

export type DetectedLanguage = 'nepali-devanagari' | 'nepali-romanized' | 'english' | 'mixed-nepali-english'

export interface LanguageDetectionResult {
  language: DetectedLanguage
  confidence: number // 0 to 1
  script: 'devanagari' | 'latin' | 'mixed'
  details: {
    devanagariChars: number
    romanizedNepaliWords: number
    englishWords: number
    totalWords: number
  }
}

export function detectLanguage(text: string): LanguageDetectionResult {
  if (!text || text.trim().length === 0) {
    return {
      language: 'english',
      confidence: 0,
      script: 'latin',
      details: { devanagariChars: 0, romanizedNepaliWords: 0, englishWords: 0, totalWords: 0 },
    }
  }

  const devanagariChars = (text.match(HAS_DEVANAGARI) || []).length
  const words = text
    .toLowerCase()
    .replace(/[^\u0900-\u097Fa-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0)

  let romanizedNepaliWords = 0
  let englishWords = 0

  for (const word of words) {
    // Strip trailing punctuation
    const cleanWord = word.replace(/[.,!?;:]+$/, '')
    if (ROMANIZED_NEPALI_WORDS.has(cleanWord)) {
      romanizedNepaliWords++
    } else if (ENGLISH_MARKERS.has(cleanWord)) {
      englishWords++
    } else if (/[a-z]/.test(cleanWord)) {
      // Unknown Latin word - check for Nepali phonetic patterns
      if (ROMANIZED_NEPALI_PATTERNS.some((p) => p.test(cleanWord))) {
        romanizedNepaliWords++
      } else {
        englishWords++
      }
    }
  }

  const totalWords = words.length
  const devanagariRatio = devanagariChars / text.length
  const romanizedRatio = totalWords > 0 ? romanizedNepaliWords / totalWords : 0
  const englishRatio = totalWords > 0 ? englishWords / totalWords : 0

  let language: DetectedLanguage
  let script: 'devanagari' | 'latin' | 'mixed'
  let confidence: number

  if (devanagariChars > 0 && romanizedNepaliWords > 0) {
    language = 'mixed-nepali-english'
    script = 'mixed'
    confidence = Math.min(0.95, 0.6 + devanagariRatio * 0.3 + romanizedRatio * 0.2)
  } else if (devanagariChars > 0 && englishWords > 0) {
    language = 'mixed-nepali-english'
    script = 'mixed'
    confidence = Math.min(0.9, 0.5 + devanagariRatio * 0.3 + englishRatio * 0.2)
  } else if (devanagariChars > 0) {
    language = 'nepali-devanagari'
    script = 'devanagari'
    confidence = Math.min(0.98, 0.7 + devanagariRatio * 0.28)
  } else if (romanizedNepaliWords > 0 && englishWords > 0) {
    language = 'mixed-nepali-english'
    script = 'latin'
    confidence = Math.min(0.85, 0.5 + romanizedRatio * 0.25 + englishRatio * 0.1)
  } else if (romanizedNepaliWords > 0) {
    language = 'nepali-romanized'
    script = 'latin'
    confidence = Math.min(0.85, 0.55 + romanizedRatio * 0.3)
  } else if (englishWords > 0) {
    language = 'english'
    script = 'latin'
    confidence = Math.min(0.9, 0.5 + englishRatio * 0.3)
  } else {
    // Fallback: if it has Latin characters but no recognized words, default to English
    language = /[a-z]/.test(text.toLowerCase()) ? 'english' : 'nepali-devanagari'
    script = /[a-z]/.test(text.toLowerCase()) ? 'latin' : 'devanagari'
    confidence = 0.4
  }

  return { language, confidence, script, details: { devanagariChars, romanizedNepaliWords, englishWords, totalWords } }
}

export function getLanguageInstruction(detected: LanguageDetectionResult): string {
  switch (detected.language) {
    case 'nepali-devanagari':
      return 'Respond in Nepali using Devanagari script. Preserve the Nepali language naturally.'
    case 'nepali-romanized':
      return 'Respond in Nepali using Romanized script (Latin characters). Match the user\u2019s romanized style.'
    case 'english':
      return 'Respond in English.'
    case 'mixed-nepali-english':
      return 'Respond in the same mixed Nepali-English style as the user. Preserve code-switching naturally.'
  }
}

export function getPreferredLanguageKey(detected: LanguageDetectionResult): string {
  switch (detected.language) {
    case 'nepali-devanagari': return 'ne'
    case 'nepali-romanized': return 'ne-Latn'
    case 'english': return 'en'
    case 'mixed-nepali-english': return 'ne-en'
  }
}
