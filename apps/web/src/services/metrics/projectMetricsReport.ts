export interface ProjectMetricsReport {
  projectName: string
  projectPath?: string
  createdAt: Date
  overview: { label: string; value: string }[]
  indexing: { label: string; value: string }[]
  systems: { name: string; state: string; detail: string }[]
  techStack: string[]
  languages: { name: string; pct: number }[]
  apis: { name: string; state: string; detail: string }[]
}

function safeFileName(value: string) {
  return value.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'project'
}

/**
 * Creates a browser-local PDF. No project content, API key, or metrics are sent
 * to an external service during export.
 */
export async function createProjectMetricsPdf(report: ProjectMetricsReport) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 42
  const contentWidth = pageWidth - margin * 2
  let y = 0

  const addHeader = () => {
    doc.setFillColor(255, 204, 0)
    doc.rect(0, 0, pageWidth, 70, 'F')
    doc.setTextColor(26, 26, 26)
    doc.setFont('courier', 'bold')
    doc.setFontSize(10)
    doc.text('SAGEWEAVE / LOCAL PROJECT REPORT', margin, 26)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(21)
    doc.text('Project Metrics', margin, 53)
    y = 98
  }

  const addFooter = (page: number, total: number) => {
    doc.setDrawColor(180, 180, 180)
    doc.line(margin, pageHeight - 30, pageWidth - margin, pageHeight - 30)
    doc.setTextColor(100, 100, 100)
    doc.setFont('courier', 'normal')
    doc.setFontSize(8)
    doc.text('Generated locally by SageWeave', margin, pageHeight - 17)
    doc.text(`Page ${page} of ${total}`, pageWidth - margin, pageHeight - 17, { align: 'right' })
  }

  const ensureSpace = (height: number) => {
    if (y + height <= pageHeight - 48) return
    doc.addPage()
    addHeader()
  }

  const heading = (title: string, contentReserve = 0) => {
    // Keep a section title with its first card or row instead of leaving a
    // stranded heading at the bottom of the preceding page.
    ensureSpace(28 + contentReserve)
    doc.setDrawColor(26, 26, 26)
    doc.setLineWidth(1)
    doc.line(margin, y, pageWidth - margin, y)
    y += 14
    doc.setTextColor(26, 26, 26)
    doc.setFont('courier', 'bold')
    doc.setFontSize(9)
    doc.text(title.toUpperCase(), margin, y)
    y += 16
  }

  const metricGrid = (items: { label: string; value: string }[]) => {
    const columns = 2
    const gap = 10
    const cellWidth = (contentWidth - gap) / columns
    const cellHeight = 46
    for (let index = 0; index < items.length; index += columns) {
      ensureSpace(cellHeight + 8)
      items.slice(index, index + columns).forEach((item, column) => {
        const x = margin + column * (cellWidth + gap)
        doc.setFillColor(247, 244, 238)
        doc.setDrawColor(26, 26, 26)
        doc.rect(x, y, cellWidth, cellHeight, 'FD')
        doc.setTextColor(105, 105, 105)
        doc.setFont('courier', 'normal')
        doc.setFontSize(8)
        doc.text(item.label.toUpperCase(), x + 10, y + 14)
        doc.setTextColor(26, 26, 26)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(14)
        const value = doc.splitTextToSize(item.value, cellWidth - 20).slice(0, 2)
        doc.text(value, x + 10, y + 32)
      })
      y += cellHeight + 8
    }
  }

  const detailRows = (items: { name: string; state: string; detail: string }[]) => {
    for (const item of items) {
      const detail = doc.splitTextToSize(item.detail, contentWidth - 138)
      const rowHeight = Math.max(42, detail.length * 11 + 22)
      ensureSpace(rowHeight)
      doc.setFillColor(255, 255, 255)
      doc.setDrawColor(190, 190, 190)
      doc.rect(margin, y, contentWidth, rowHeight, 'FD')
      doc.setTextColor(26, 26, 26)
      doc.setFont('courier', 'bold')
      doc.setFontSize(9)
      doc.text(item.name, margin + 10, y + 16)
      doc.setTextColor(40, 100, 64)
      doc.setFontSize(8)
      doc.text(item.state.toUpperCase(), margin + 10, y + 30)
      doc.setTextColor(68, 71, 72)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
      doc.text(detail, margin + 128, y + 16)
      y += rowHeight + 7
    }
  }

  addHeader()
  doc.setTextColor(26, 26, 26)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.text(report.projectName, margin, y)
  y += 17
  doc.setTextColor(100, 100, 100)
  doc.setFont('courier', 'normal')
  doc.setFontSize(8)
  doc.text(`Created ${report.createdAt.toLocaleString()}`, margin, y)
  y += 12
  if (report.projectPath) {
    const lines = doc.splitTextToSize(report.projectPath, contentWidth)
    doc.text(lines, margin, y)
    y += lines.length * 10
  }
  y += 16

  heading('Project overview', 100)
  metricGrid(report.overview)
  heading('Indexing and storage', 100)
  metricGrid(report.indexing)
  heading('System breakdown', 52)
  detailRows(report.systems)
  heading('Tech stack and languages', 52)
  const tech = report.techStack.length ? report.techStack.join('  |  ') : 'No framework signals detected from the indexed project.'
  const language = report.languages.length
    ? report.languages.map((item) => `${item.name} ${item.pct}%`).join('  |  ')
    : 'No indexed language distribution is available.'
  detailRows([
    { name: 'Tech stack', state: 'detected', detail: tech },
    { name: 'Languages', state: 'indexed', detail: language },
  ])
  heading('APIs and local services', 52)
  detailRows(report.apis)

  const totalPages = doc.getNumberOfPages()
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page)
    addFooter(page, totalPages)
  }
  return doc
}

export async function downloadProjectMetricsReport(report: ProjectMetricsReport): Promise<void> {
  const doc = await createProjectMetricsPdf(report)
  doc.save(`sageweave-${safeFileName(report.projectName)}-metrics.pdf`)
}
