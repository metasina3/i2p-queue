package main

import (
	"bytes"
	"context"
	"crypto/subtle"
	_ "embed"
	"fmt"
	"io"
	"net/http"
	"strings"
	"unicode"

	"github.com/tdewolff/canvas"
	"github.com/tdewolff/canvas/renderers/pdf"
	"github.com/xuri/excelize/v2"
)

// Vazirmatn 33.003, SIL Open Font License. See fonts/OFL.txt.
//
//go:embed fonts/Vazirmatn-Regular.ttf
var exportFont []byte

const unavailableLabel = "نیازمند تعیین رمز جدید"

type credentialRow struct {
	name, password string
}

func (s *store) authorizeExport(ctx context.Context, token, password string) error {
	if _, err := authenticate(ctx, s.db, token, "admin"); err != nil {
		return err
	}
	var hash []byte
	if err := s.db.QueryRowContext(ctx, "SELECT verifier FROM admin_credentials WHERE id=1").Scan(&hash); err != nil {
		return err
	}
	derived, err := s.derive(ctx, password, hash[:saltSize])
	if err != nil {
		return err
	}
	if subtle.ConstantTimeCompare(derived, hash[saltSize:]) != 1 {
		return errRecentlyAuthenticated
	}
	return nil
}

func (s *store) exportCredentials(ctx context.Context, token, format string) ([]credentialRow, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	p, err := authenticate(ctx, tx, token, "admin")
	if err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT f.id,f.name,c.sealed_password FROM faculties f
		JOIN faculty_credentials c ON c.faculty_id=f.id ORDER BY f.position,f.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []credentialRow
	for rows.Next() {
		var id int64
		var row credentialRow
		var sealed []byte
		if err := rows.Scan(&id, &row.name, &sealed); err != nil {
			return nil, err
		}
		row.password, err = s.openPassword(id, sealed)
		if err == errUnavailable {
			row.password = unavailableLabel
		} else if err != nil {
			return nil, err
		}
		result = append(result, row)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := auditAccess(ctx, tx, p, "export_"+format, 0, ""); err != nil {
		return nil, err
	}
	return result, tx.Commit()
}

func (a *server) export(w http.ResponseWriter, r *http.Request) {
	format := r.PathValue("format")
	if format != "xlsx" && format != "pdf" {
		writeError(w, errMissing)
		return
	}
	if !allowAccess(w, &a.exportLimiter, a.clientIP(r)) {
		return
	}
	var payload struct {
		Password string `json:"password"`
	}
	if err := readJSON(w, r, &payload); err != nil || len(payload.Password) == 0 || len(payload.Password) > 128 {
		writeError(w, errInvalid)
		return
	}
	ctx, token := r.Context(), a.token(r)
	if err := a.store.authorizeExport(ctx, token, payload.Password); err != nil {
		writeError(w, err)
		return
	}
	rows, err := a.store.exportCredentials(ctx, token, format)
	if err != nil {
		writeError(w, err)
		return
	}
	var file bytes.Buffer
	var mime string
	if format == "xlsx" {
		mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
		err = writeXLSX(&file, rows)
	} else {
		mime = "application/pdf"
		err = writePDF(&file, rows)
	}
	if err != nil {
		writeError(w, err)
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Content-Disposition", `attachment; filename="faculty-credentials.`+format+`"`)
	_, _ = file.WriteTo(w)
}

func writeXLSX(out io.Writer, rows []credentialRow) error {
	file := excelize.NewFile()
	defer file.Close()
	const sheet = "رمزهای دانشکده"
	if err := file.SetSheetName("Sheet1", sheet); err != nil {
		return err
	}
	rtl := true
	if err := file.SetSheetView(sheet, 0, &excelize.ViewOptions{RightToLeft: &rtl}); err != nil {
		return err
	}
	if err := file.SetColWidth(sheet, "A", "B", 48); err != nil {
		return err
	}
	if err := file.SetPanes(sheet, &excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"}); err != nil {
		return err
	}
	style, err := file.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true, Color: "202834"}, Fill: excelize.Fill{Type: "pattern", Color: []string{"F1EEE9"}, Pattern: 1}})
	if err != nil {
		return err
	}
	if err := file.SetCellStyle(sheet, "A1", "B1", style); err != nil {
		return err
	}
	writeRow := func(n int, name, password string) error {
		if err := file.SetCellStr(sheet, fmt.Sprintf("A%d", n), name); err != nil {
			return err
		}
		return file.SetCellStr(sheet, fmt.Sprintf("B%d", n), password)
	}
	if err := writeRow(1, "دانشکده", "رمز مشترک منشی"); err != nil {
		return err
	}
	for i, row := range rows {
		if err := writeRow(i+2, row.name, row.password); err != nil {
			return err
		}
	}
	return file.Write(out)
}

func writePDF(out io.Writer, rows []credentialRow) error {
	font, err := canvas.LoadFont(exportFont, 0, canvas.FontRegular)
	if err != nil {
		return err
	}
	const width, height, margin, split = 297.0, 210.0, 18.0, 174.0
	options := pdf.DefaultOptions
	options.Language = "fa"
	document := pdf.New(out, width, height, &options)
	text := canvas.NewContext(document)
	ink := canvas.Hex("#202834")
	secondary := canvas.Hex("#515c66")
	title := font.Face(21, ink)
	label := font.Face(12, ink)
	body := font.Face(11, ink)
	note := font.Face(10, secondary)
	line := func(x, y float64, face *canvas.FontFace, value string, alignment canvas.TextAlign) {
		text.DrawText(x, y, canvas.NewTextLine(face, value, alignment))
	}
	background := func(x, y, w, h float64, color string) {
		text.SetFillColor(canvas.Hex(color))
		text.DrawPath(x, y, canvas.Rectangle(w, h))
	}
	page := 0
	newPage := func() float64 {
		if page > 0 {
			document.NewPage(width, height)
		}
		page++
		line(width-margin, 186, title, "رمزهای دانشکده‌ها", canvas.Right)
		line(width-margin, 175, note, "جشنواره ایده تا محصول  ·  دسترسی محدود", canvas.Right)
		background(margin, 162, width-2*margin, 0.6, "#d08250")
		background(margin, 146, width-2*margin, 14, "#f1eee9")
		line(width-margin-4, 151, label, "دانشکده", canvas.Right)
		line(split-4, 151, label, "رمز مشترک منشی", canvas.Right)
		line(width-margin, 14, note, "صفحه "+persianDigits(page), canvas.Right)
		line(margin, 14, note, "مقدار دقیق نویسه‌های خارج از قلم در XLSX آمده است", canvas.Left)
		return 146
	}
	y := newPage()
	for _, row := range rows {
		name := pdfLines(body, pdfText(font, row.name), width-margin-split-8)
		password := pdfLines(body, pdfText(font, row.password), split-margin-8)
		height := float64(max(len(name), len(password)))*6 + 8
		if y-height < 23 {
			y = newPage()
		}
		for i, value := range name {
			line(width-margin-4, y-8-float64(i)*6, body, value, canvas.Right)
		}
		for i, value := range password {
			line(split-4, y-8-float64(i)*6, body, value, canvas.Right)
		}
		y -= height
		background(margin, y, width-2*margin, 0.25, "#dedbd5")
	}
	if len(rows) == 0 {
		line(width-margin-4, y-9, note, "دانشکده‌ای ثبت نشده است", canvas.Right)
	}
	return document.Close()
}

// Preserve unsupported characters as visible Unicode code points in the PDF.
// Spreadsheet cells always retain the original value.
func pdfText(font *canvas.Font, value string) string {
	if !strings.ContainsFunc(value, func(r rune) bool {
		return r != '\u200c' && r != '\u200d' && (unicode.Is(unicode.Cf, r) || font.GlyphIndex(r) == 0)
	}) {
		return value
	}
	var output strings.Builder
	for _, r := range value {
		switch {
		case r == '\u200c' || r == '\u200d':
			output.WriteRune(r)
		case r == '\\':
			output.WriteString(`\\`)
		case unicode.Is(unicode.Cf, r) || font.GlyphIndex(r) == 0:
			fmt.Fprintf(&output, `\u{%X}`, r)
		default:
			output.WriteRune(r)
		}
	}
	return output.String()
}

func pdfLines(face *canvas.FontFace, value string, width float64) []string {
	var lines []string
	for canvas.NewTextLine(face, value, canvas.Right).Bounds().W() > width {
		end, space := 0, 0
		for i, r := range value {
			if i == 0 {
				continue
			}
			if canvas.NewTextLine(face, value[:i], canvas.Right).Bounds().W() > width {
				break
			}
			end = i
			if r == ' ' {
				space = i + 1
			}
		}
		if end == 0 {
			break
		}
		if space != 0 && space > end/2 {
			end = space
		}
		lines = append(lines, value[:end])
		value = value[end:]
	}
	return append(lines, value)
}

func persianDigits(n int) string {
	return strings.Map(func(r rune) rune { return r - '0' + '۰' }, fmt.Sprint(n))
}
