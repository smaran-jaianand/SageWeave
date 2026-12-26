import mammoth from 'mammoth'
import { PDFParse } from 'pdf-parse'

const TEXT_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'srt', 'vtt'])

function extensionFor(name) {
  const match = String(name ?? '').toLowerCase().match(/\.([a-z0-9]+)$/)
  return match?.[1] ?? ''
}

function cleanText(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function plainSections(text) {
  const blocks = cleanText(text).split(/\n{2,}/).filter(Boolean)
  return blocks.map((block, index) => ({ locator: `Section ${index + 1}`, text: block }))
}

export function isSupportedStudyDocument(name) {
  return ['pdf', 'docx', ...TEXT_EXTENSIONS].includes(extensionFor(name))
}

export async function extractStudyDocument({ name, buffer }) {
  const extension = extensionFor(name)
  if (!isSupportedStudyDocument(name)) throw new Error('Supported study files are PDF, DOCX, TXT, Markdown, SRT, and VTT.')

  if (TEXT_EXTENSIONS.has(extension)) {
    const text = cleanText(Buffer.from(buffer).toString('utf8'))
    return { text, sections: plainSections(text), pageCount: 0, wordCount: text.split(/\s+/).filter(Boolean).length }
  }

  if (extension === 'docx') {
    const result = await mammoth.extractRawText({ buffer: Buffer.from(buffer) })
    const text = cleanText(result.value)
    return { text, sections: plainSections(text), pageCount: 0, wordCount: text.split(/\s+/).filter(Boolean).length }
  }

  const parser = new PDFParse({ data: Buffer.from(buffer) })
  try {
    const info = await parser.getInfo({ parsePageInfo: true })
    const pageCount = Math.max(1, Number(info.total ?? info.pages?.length ?? 1))
    const sections = []
    for (let page = 1; page <= pageCount; page += 1) {
      const result = await parser.getText({ partial: [page] })
      const text = cleanText(result.text)
      if (text) sections.push({ locator: `Page ${page}`, text })
    }
    const text = sections.map((section) => section.text).join('\n\n')
    return { text, sections: sections.length ? sections : plainSections(text), pageCount, wordCount: text.split(/\s+/).filter(Boolean).length }
  } finally {
    await parser.destroy().catch(() => undefined)
  }
}
