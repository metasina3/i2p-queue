package main

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/tdewolff/canvas"
	"github.com/tdewolff/canvas/renderers/pdf"
	"github.com/tdewolff/canvas/renderers/rasterizer"
	"github.com/xuri/excelize/v2"
	ptime "github.com/yaa110/go-persian-calendar"
	"golang.org/x/image/webp"
)

type reportRequest struct {
	Kind            string  `json:"kind"`
	From            string  `json:"from"`
	To              string  `json:"to"`
	FacultyIDs      []int64 `json:"faculty_ids"`
	IncludeArchived bool    `json:"include_archived"`
}

var reportTitles = map[string]string{
	"timeline": "تایم‌لاین کامل نوبت‌ها", "absent": "گزارش غایبین", "presenting": "گزارش تیم‌های حاضر",
	"pending": "گزارش نوبت‌های بلاتکلیف", "faculty_stats": "آمار دانشکده‌ها", "total_stats": "آمار کل جشنواره",
}

var reportStatuses = map[string]string{"called": "بلاتکلیف", "idle": "بلاتکلیف", "absent": "غایب", "presenting": "حاضر"}

type reportColumn struct {
	title string
	width float64
}

type reportTable struct {
	title, period string
	columns       []reportColumn
	rows          [][]any
}

func reportDate(at time.Time) string {
	d := ptime.New(at.In(tehran))
	y, m, day := d.Date()
	return mapDigits(fmt.Sprintf("%04d/%02d/%02d", y, m, day))
}

func mapDigits(value string) string {
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return '۰' + r - '0'
		}
		return r
	}, value)
}

type attendanceTotals struct{ present, absent, pending int }

func (a *server) reportData(ctx context.Context, token string, req reportRequest) (reportTable, error) {
	title, known := reportTitles[req.Kind]
	if !known {
		return reportTable{}, errInvalid
	}
	start, end := int64(-62135596800), int64(253402300800)
	period := "تمام تاریخچه"
	if req.From != "" || req.To != "" {
		var err error
		start, end, err = timelineBounds("", req.From, req.To)
		if err != nil {
			return reportTable{}, err
		}
		period = reportDate(time.Unix(start, 0))
		if req.To != req.From {
			period += " تا " + reportDate(time.Unix(end-1, 0))
		}
	}
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		return reportTable{}, err
	}
	defer tx.Rollback()
	if _, err := authenticate(ctx, tx, token, "admin"); err != nil {
		return reportTable{}, err
	}
	roster, err := faculties(ctx, tx, "")
	if err != nil {
		return reportTable{}, err
	}
	tickets, err := timeline(ctx, tx, start, end)
	if err != nil {
		return reportTable{}, err
	}
	if err := tx.Commit(); err != nil {
		return reportTable{}, err
	}

	requested := make(map[int64]bool, len(req.FacultyIDs))
	for _, id := range req.FacultyIDs {
		if id < 1 {
			return reportTable{}, errInvalid
		}
		requested[id] = true
	}
	allowed := make(map[int64]faculty)
	for _, f := range roster {
		if (req.IncludeArchived || f.ArchivedAt == 0) && (len(requested) == 0 || requested[f.ID]) {
			allowed[f.ID] = f
		}
	}
	if len(requested) > 0 && len(requested) != len(allowed) {
		return reportTable{}, errInvalid
	}
	table := reportTable{title: title, period: period}
	if req.Kind == "faculty_stats" || req.Kind == "total_stats" {
		table.columns = []reportColumn{{"دانشکده", 93}, {"کل نوبت‌ها", 45}, {"حاضر", 45}, {"غایب", 45}, {"بلاتکلیف", 45}}
		totals := make(map[int64]attendanceTotals)
		for _, t := range tickets {
			if _, ok := allowed[t.FacultyID]; !ok {
				continue
			}
			id := t.FacultyID
			if req.Kind == "total_stats" {
				id = 0
			}
			row := totals[id]
			switch t.Status {
			case "presenting":
				row.present++
			case "absent":
				row.absent++
			default:
				row.pending++
			}
			totals[id] = row
		}
		stats := func(id int64, name string) {
			n := totals[id]
			table.rows = append(table.rows, []any{name, n.present + n.absent + n.pending, n.present, n.absent, n.pending})
		}
		if req.Kind == "total_stats" {
			stats(0, "کل جشنواره")
		} else {
			for _, f := range roster {
				if _, ok := allowed[f.ID]; ok {
					stats(f.ID, f.Name)
				}
			}
		}
		return table, nil
	}

	table.columns = []reportColumn{{"دانشکده", 54}, {"اتاق", 43}, {"شماره", 15}, {"دور", 12}, {"تاریخ فراخوان", 32},
		{"ساعت فراخوان", 30}, {"زمان ثبت وضعیت", 43}, {"وضعیت نهایی", 25}, {"شناسه", 19}}
	for _, t := range tickets {
		f, ok := allowed[t.FacultyID]
		if !ok {
			continue
		}
		if req.Kind != "timeline" && req.Kind != t.Status && !(req.Kind == "pending" && (t.Status == "called" || t.Status == "idle")) {
			continue
		}
		name := f.Name + " (نام فعلی)"
		if t.FacultyName != nil {
			name = *t.FacultyName
		}
		room := ""
		if t.Room != nil {
			room = *t.Room
		}
		called := time.Unix(t.CalledAt, 0).In(tehran)
		var recorded any
		if t.AttendanceAt != 0 {
			recorded = time.Unix(t.AttendanceAt, 0).In(tehran)
		}
		table.rows = append(table.rows, []any{name, room, t.Number, t.Round, reportDate(called), called, recorded, reportStatuses[t.Status], t.ID})
	}
	return table, nil
}

func writeReportXLSX(out io.Writer, table reportTable, logos []image.Image) error {
	file := excelize.NewFile()
	defer file.Close()
	const sheet = "گزارش نوبت‌ها"
	const headerRow = 4
	if err := file.SetDefaultFont("Vazirmatn"); err != nil {
		return err
	}
	if err := file.SetSheetName("Sheet1", sheet); err != nil {
		return err
	}
	rtl := true
	if err := file.SetSheetView(sheet, 0, &excelize.ViewOptions{RightToLeft: &rtl}); err != nil {
		return err
	}
	if err := file.SetPanes(sheet, &excelize.Panes{Freeze: true, YSplit: headerRow, TopLeftCell: "A5", ActivePane: "bottomLeft"}); err != nil {
		return err
	}
	header, err := file.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}, Alignment: &excelize.Alignment{Horizontal: "right"}, Fill: excelize.Fill{Type: "pattern", Color: []string{"F1EEE9"}, Pattern: 1}})
	if err != nil {
		return err
	}
	body, err := file.NewStyle(&excelize.Style{Alignment: &excelize.Alignment{
		Horizontal: "right", Vertical: "center", WrapText: true,
	}})
	if err != nil {
		return err
	}
	dateStyles := make(map[string]int)
	for i, col := range table.columns {
		letter, err := excelize.ColumnNumberToName(i + 1)
		if err != nil {
			return err
		}
		if err := file.SetColWidth(sheet, letter, letter, max(12, col.width*.62)); err != nil {
			return err
		}
		if err := file.SetColStyle(sheet, letter, body); err != nil {
			return err
		}
		cell := letter + fmt.Sprint(headerRow)
		if err := file.SetCellStr(sheet, cell, col.title); err != nil {
			return err
		}
		if err := file.SetCellStyle(sheet, cell, cell, header); err != nil {
			return err
		}
	}
	if err := writeXLSXReportHeader(file, sheet, table, logos); err != nil {
		return err
	}
	if err := file.SetPageLayout(sheet, &excelize.PageLayoutOptions{
		Size: new(9), Orientation: new("landscape"), FitToWidth: new(1), FitToHeight: new(0),
	}); err != nil {
		return err
	}
	if err := file.SetDefinedName(&excelize.DefinedName{
		Name: "_xlnm.Print_Titles", RefersTo: "'" + sheet + "'!$1:$4", Scope: sheet,
	}); err != nil {
		return err
	}
	for i, row := range table.rows {
		for j, value := range row {
			if value == nil {
				continue
			}
			cell, err := excelize.CoordinatesToCellName(j+1, i+headerRow+1)
			if err != nil {
				return err
			}
			if stamp, ok := value.(time.Time); ok {
				local := time.Date(stamp.Year(), stamp.Month(), stamp.Day(), stamp.Hour(), stamp.Minute(), stamp.Second(), 0, time.UTC)
				if err := file.SetCellValue(sheet, cell, local); err != nil {
					return err
				}
				// A literal Persian calendar date displays consistently across locales.
				// The cell still contains the original local Excel date/time serial.
				date := reportDate(stamp)
				style, ok := dateStyles[date]
				if !ok {
					style, err = file.NewStyle(&excelize.Style{CustomNumFmt: new(`"` + date + `" hh:mm`), Alignment: &excelize.Alignment{Horizontal: "right", Vertical: "center"}})
					if err != nil {
						return err
					}
					dateStyles[date] = style
				}
				if err := file.SetCellStyle(sheet, cell, cell, style); err != nil {
					return err
				}
			} else if err := file.SetCellValue(sheet, cell, value); err != nil {
				return err
			}
		}
	}
	end, err := excelize.CoordinatesToCellName(len(table.columns), max(headerRow+1, len(table.rows)+headerRow))
	if err != nil {
		return err
	}
	if err := file.AutoFilter(sheet, "A4:"+end, nil); err != nil {
		return err
	}
	// AutoFilter replaces the sheet properties. Apply the print setting after it.
	if err := file.SetSheetProps(sheet, &excelize.SheetPropsOptions{FitToPage: new(true)}); err != nil {
		return err
	}
	return file.Write(out)
}

func writeXLSXReportHeader(file *excelize.File, sheet string, table reportTable, logos []image.Image) error {
	alignment := &excelize.Alignment{Horizontal: "right", Vertical: "center", WrapText: true}
	title, err := file.NewStyle(&excelize.Style{
		Font: &excelize.Font{Family: "Vazirmatn", Bold: true, Size: 14}, Alignment: alignment,
	})
	if err != nil {
		return err
	}
	if err := file.SetCellStyle(sheet, "A1", "B1", title); err != nil {
		return err
	}
	for row, label := range []string{table.title, "جشنواره ایده تا محصول دانشگاه ارومیه · " + table.period} {
		cell := fmt.Sprintf("A%d", row+1)
		if err := file.MergeCell(sheet, cell, fmt.Sprintf("B%d", row+1)); err != nil {
			return err
		}
		if err := file.SetCellStr(sheet, cell, label); err != nil {
			return err
		}
	}
	if err := file.SetRowHeight(sheet, 1, 26); err != nil {
		return err
	}
	if err := file.SetRowHeight(sheet, 2, 22); err != nil {
		return err
	}
	for i, logo := range logos {
		var content bytes.Buffer
		if err := png.Encode(&content, logo); err != nil {
			return err
		}
		cell, err := excelize.CoordinatesToCellName(i+3, 1)
		if err != nil {
			return err
		}
		bounds := logo.Bounds()
		scale := 48 / float64(max(bounds.Dx(), bounds.Dy()))
		if err := file.AddPictureFromBytes(sheet, cell, &excelize.Picture{
			Extension: ".png", File: content.Bytes(),
			Format: &excelize.GraphicOptions{
				ScaleX: scale, ScaleY: scale, OffsetX: 8, OffsetY: 6,
				LockAspectRatio: true, PrintObject: new(true),
			},
		}); err != nil {
			return err
		}
	}
	return nil
}

func reportLogos(dir string) []image.Image {
	var logos []image.Image
	for _, name := range []string{"campus.webp", "university.webp", "i2p.webp"} {
		file, err := os.Open(filepath.Join(dir, name))
		if err != nil {
			continue
		}
		img, err := webp.Decode(file)
		file.Close()
		if err == nil {
			logos = append(logos, img)
		}
	}
	return logos
}

func reportValue(value any, column int) string {
	switch v := value.(type) {
	case time.Time:
		clock := mapDigits(v.Format("15:04"))
		if column == 6 {
			return reportDate(v) + "  " + clock
		}
		return clock
	case nil:
		return "—"
	case string:
		if v == "" {
			return "—"
		}
		return mapDigits(v)
	default:
		return mapDigits(fmt.Sprint(v))
	}
}

const reportWidth, reportHeight = 297.0, 210.0

func renderReport(table reportTable, logos []image.Image, emit func(*canvas.Canvas) error) error {
	font, err := canvas.LoadFont(exportFont, 0, canvas.FontRegular)
	if err != nil {
		return err
	}
	ink := canvas.Hex("#202834")
	title, body, sub := font.Face(16, ink), font.Face(8.7, ink), font.Face(9.5, ink)
	const margin = 12.0
	var page *canvas.Canvas
	var pen *canvas.Context
	var y float64
	number := 0
	line := func(face *canvas.FontFace, value string, x, y float64) {
		pen.DrawText(x, y, canvas.NewTextLine(face, pdfText(font, value), canvas.Right))
	}
	fill := func(x, y, w, h float64, color string) {
		pen.SetFillColor(canvas.Hex(color))
		pen.DrawPath(x, y, canvas.Rectangle(w, h))
	}
	newPage := func() error {
		if page != nil {
			if err := emit(page); err != nil {
				return err
			}
		}
		number++
		page = canvas.New(reportWidth, reportHeight)
		pen = canvas.NewContext(page)
		fill(0, 0, reportWidth, reportHeight, "#ffffff")
		line(title, table.title, reportWidth-margin, 191)
		line(sub, "جشنواره ایده تا محصول دانشگاه ارومیه · "+table.period, reportWidth-margin, 180)
		for i, img := range logos {
			bounds := img.Bounds()
			pen.DrawImage(margin+float64(i)*19, 178, img, canvas.DPMM(float64(max(bounds.Dx(), bounds.Dy()))/15))
		}
		line(sub, "صفحه "+persianDigits(number), reportWidth-margin, 9)
		fill(margin, 167, reportWidth-2*margin, 0.6, "#d08250")
		fill(margin, 155, reportWidth-2*margin, 10, "#f1eee9")
		x := reportWidth - margin
		for _, col := range table.columns {
			line(body, col.title, x-2, 158.5)
			x -= col.width
		}
		y = 155
		return nil
	}
	if err := newPage(); err != nil {
		return err
	}
	for _, row := range table.rows {
		lines := make([][]string, len(row))
		needed := 0
		for j, value := range row {
			lines[j] = pdfLines(body, pdfText(font, reportValue(value, j)), table.columns[j].width-4)
			needed = max(needed, len(lines[j]))
		}
		for offset := 0; offset < needed; {
			if y-8.5 < 16 {
				if err := newPage(); err != nil {
					return err
				}
			}
			count := min(needed-offset, int((y-20)/4.5))
			x := reportWidth - margin
			for j, cell := range lines {
				for n := offset; n < min(len(cell), offset+count); n++ {
					line(body, cell[n], x-2, y-5-float64(n-offset)*4.5)
				}
				x -= table.columns[j].width
			}
			y -= float64(count)*4.5 + 4
			fill(margin, y, reportWidth-2*margin, 0.2, "#e2dfda")
			offset += count
		}
	}
	if len(table.rows) == 0 {
		line(sub, "نوبتی در این گزارش ثبت نشده است", reportWidth-margin-2, y-8)
	}
	return emit(page)
}

func writeReportPDF(out io.Writer, table reportTable, logos []image.Image) error {
	options := pdf.DefaultOptions
	options.Language = "fa"
	doc := pdf.New(out, reportWidth, reportHeight, &options)
	first := true
	err := renderReport(table, logos, func(page *canvas.Canvas) error {
		if !first {
			doc.NewPage(reportWidth, reportHeight)
		}
		first = false
		page.RenderTo(doc)
		return nil
	})
	closeErr := doc.Close()
	if err != nil {
		return err
	}
	return closeErr
}

func writeReportPNG(out io.Writer, table reportTable, logos []image.Image) (bool, error) {
	var first bytes.Buffer
	var archive *zip.Writer
	number := 0
	writePage := func(reader io.Reader, page int) error {
		entry, err := archive.Create(fmt.Sprintf("report-%03d.png", page))
		if err != nil {
			return err
		}
		_, err = io.Copy(entry, reader)
		return err
	}
	err := renderReport(table, logos, func(page *canvas.Canvas) error {
		number++
		image := rasterizer.Draw(page, canvas.DPMM(6), canvas.DefaultColorSpace)
		if number == 1 {
			return png.Encode(&first, image)
		}
		if archive == nil {
			archive = zip.NewWriter(out)
			if err := writePage(&first, 1); err != nil {
				return err
			}
		}
		entry, err := archive.Create(fmt.Sprintf("report-%03d.png", number))
		if err != nil {
			return err
		}
		return png.Encode(entry, image)
	})
	if err != nil {
		return archive != nil, err
	}
	if archive != nil {
		return true, archive.Close()
	}
	_, err = io.Copy(out, &first)
	return false, err
}

func (a *server) report(w http.ResponseWriter, r *http.Request) {
	format := r.PathValue("format")
	if format != "xlsx" && format != "pdf" && format != "png" {
		writeError(w, errMissing)
		return
	}
	var req reportRequest
	if err := readJSON(w, r, &req); err != nil {
		writeError(w, err)
		return
	}
	table, err := a.reportData(r.Context(), a.token(r), req)
	if err != nil {
		writeError(w, err)
		return
	}
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(85 * time.Second))
	var output bytes.Buffer
	contentType := "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	logos := reportLogos(a.brandingDir)
	switch format {
	case "xlsx":
		err = writeReportXLSX(&output, table, logos)
	case "pdf":
		contentType = "application/pdf"
		err = writeReportPDF(&output, table, logos)
	case "png":
		contentType = "image/png"
		var paginated bool
		paginated, err = writeReportPNG(&output, table, logos)
		if paginated {
			contentType, format = "application/zip", "zip"
		}
	}
	if err != nil {
		writeError(w, err)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=i2p-report.%s", format))
	_, _ = output.WriteTo(w)
}
