#!/usr/bin/env python3
"""Build the Wine List Sheet workbook.

Glass-price rules match src/lib/wineListPricing.ts:
exact = cost / target / pours, menu = ROUNDUP(exact, 0).
Sparkling defaults to 4 pours. Still defaults to 4.5.
House 25%, mid 28%, premium 32%. Bottle price = cost x 3.
"""

from __future__ import annotations

from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import FormulaRule
from openpyxl.worksheet.worksheet import Worksheet

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "wine-list-sheet.xlsx"

NAVY = "4A1525"
YELLOW = "FFF6D8"
GRAY = "F3F0F1"
GREEN = "E5F6EA"
SAMPLE = "E8EEF6"
WHITE = "FFFFFF"

TITLE = Font(name="Calibri", size=22, bold=True, color=NAVY)
BODY = Font(name="Calibri", size=12, color="1A1014")
HEADER = Font(name="Calibri", size=11, bold=True, color=WHITE)
HINT = Font(name="Calibri", size=12, italic=True, color="5C4A52")

FILL_HEADER = PatternFill("solid", fgColor=NAVY)
FILL_INPUT = PatternFill("solid", fgColor=YELLOW)
FILL_FORMULA = PatternFill("solid", fgColor=GRAY)
FILL_ANSWER = PatternFill("solid", fgColor=GREEN)
FILL_SAMPLE = PatternFill("solid", fgColor=SAMPLE)

WRAP = Alignment(wrap_text=True, vertical="center")
LEFT = Alignment(wrap_text=True, vertical="top")

HEADERS = [
    "Wine",
    "Color",
    "Tier",
    "By the glass",
    "Bottle cost",
    "Pours (optional)",
    "Pours used",
    "Target pour cost",
    "Exact glass price",
    "Suggested glass price",
    "Your glass price",
    "Glass price on the list",
    "Cost per pour",
    "Glass pour cost",
    "Profit per glass",
    "Suggested bottle price",
    "Your bottle price",
    "Bottle price on the list",
    "Bottle pour cost",
    "Profit per bottle",
    "Glasses to cover the bottle",
    "Flag",
]

INPUT_COLS = {1, 2, 3, 4, 5, 6, 11, 17}
ANSWER_COLS = {12, 18}
WIDTHS = [
    22, 14, 12, 14, 14, 16, 14, 16, 16, 18, 16, 20, 14, 16, 16, 18, 16, 22, 16, 16, 18, 42
]

EXAMPLES = [
    ("House Cabernet", "Red", "House", "Yes", 11),
    ("Pinot Noir", "Red", "Mid", "Yes", 22),
    ("Prosecco", "Sparkling", "Mid", "Yes", 14),
    ("Reserve Cabernet", "Red", "Premium", "No", 38),
    ("Sauvignon Blanc", "White", "House", "Yes", 9),
    ("Barolo", "Red", "Premium", "Yes", 45),
]


def row_formulas(r: int) -> dict[str, str]:
    cost = f"E{r}"
    return {
        f"G{r}": f'=IF({cost}="","",IF(F{r}<>"",F{r},IF(B{r}="Sparkling",Settings!$B$4,Settings!$B$3)))',
        f"H{r}": f'=IF({cost}="","",IF(C{r}="Premium",Settings!$B$8,IF(C{r}="Mid",Settings!$B$7,Settings!$B$6)))',
        f"I{r}": f'=IF(OR({cost}="",G{r}="",H{r}="",H{r}=0,G{r}=0),"",{cost}/H{r}/G{r})',
        f"J{r}": f'=IF(OR(I{r}="",D{r}="No"),"",ROUNDUP(I{r},0))',
        f"L{r}": f'=IF({cost}="","",IF(D{r}="No","",IF(K{r}<>"",K{r},J{r})))',
        f"M{r}": f'=IF(OR({cost}="",G{r}="",G{r}=0),"",{cost}/G{r})',
        f"N{r}": f'=IF(OR(L{r}="",M{r}="",L{r}=0),"",M{r}/L{r})',
        f"O{r}": f'=IF(OR(L{r}="",M{r}=""),"",L{r}-M{r})',
        f"P{r}": f'=IF({cost}="","",ROUND({cost}*Settings!$B$5,0))',
        f"R{r}": f'=IF({cost}="","",IF(Q{r}<>"",Q{r},P{r}))',
        f"S{r}": f'=IF(OR(R{r}="",R{r}=0),"",{cost}/R{r})',
        f"T{r}": f'=IF(OR({cost}="",R{r}=""),"",R{r}-{cost})',
        f"U{r}": f'=IF(OR({cost}="",L{r}="",L{r}=0),"",ROUNDUP({cost}/L{r},0))',
        f"V{r}": (
            f'=IF({cost}="","",IF(D{r}="No","Bottle only",'
            f'IF(AND(N{r}<>"",N{r}>H{r}+0.005),"Glass price is under your target",'
            f'IF(C{r}="Premium","Premium by the glass spoils if it sits",""))))'
        ),
    }


def style_header(ws: Worksheet) -> None:
    for col, width in enumerate(WIDTHS, start=1):
        ws.column_dimensions[get_column_letter(col)].width = width
    for col in range(1, len(HEADERS) + 1):
        cell = ws.cell(4, col, HEADERS[col - 1])
        cell.font = HEADER
        cell.fill = FILL_HEADER
        cell.alignment = WRAP
    ws.row_dimensions[4].height = 36
    ws.freeze_panes = "A5"
    ws.auto_filter.ref = f"A4:V{ws.max_row}"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_setup.paperSize = ws.PAPERSIZE_LETTER
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.horizontalCentered = True
    ws.print_title_rows = "1:4"
    ws.page_setup.orientation = "landscape"
    ws.sheet_view.showGridLines = False
    ws.oddHeader.left.text = "Wine List Sheet"
    ws.oddFooter.left.text = "Yellow cells are yours. Gray cells are formulas. Green cells are the prices to print."
    ws.page_margins.left = 0.4
    ws.page_margins.right = 0.4
    ws.page_margins.top = 0.6
    ws.page_margins.bottom = 0.6


def apply_money_formats(ws: Worksheet, row: int) -> None:
    for col in (5, 9, 13, 15, 16, 20):
        ws.cell(row, col).number_format = '"$"#,##0.00'
    for col in (10, 11, 12, 17, 18):
        ws.cell(row, col).number_format = '"$"#,##0'
    for col in (6, 7):
        ws.cell(row, col).number_format = "0.0"
    for col in (8, 14, 19):
        ws.cell(row, col).number_format = "0.0%"


def paint_row(ws: Worksheet, row: int) -> None:
    for col in range(1, len(HEADERS) + 1):
        cell = ws.cell(row, col)
        cell.font = BODY
        cell.alignment = Alignment(vertical="center", wrap_text=col == 22)
        if col in ANSWER_COLS:
            cell.fill = FILL_ANSWER
        elif col in INPUT_COLS:
            cell.fill = FILL_INPUT
        elif col != 22:
            cell.fill = FILL_FORMULA
    apply_money_formats(ws, row)


def write_list_sheet(ws: Worksheet, last_row: int, examples: list[tuple] | None) -> None:
    ws["A1"] = "Wine list" if ws.title == "Wine list" else "Example"
    ws["A1"].font = TITLE
    ws["A2"] = "Type in the yellow cells. Gray cells calculate. Green cells are the prices to print."
    ws["A2"].font = HINT
    ws.merge_cells("A2:V2")
    for row in range(5, last_row + 1):
        for cell_ref, formula in row_formulas(row).items():
            ws[cell_ref] = formula
        paint_row(ws, row)
    if examples:
        for offset, example in enumerate(examples):
            row = 5 + offset
            for col, value in enumerate(example, start=1):
                ws.cell(row, col, value)
    color = DataValidation(type="list", formula1='"Red,White,Rosé,Sparkling"', allow_blank=True)
    tier = DataValidation(type="list", formula1='"House,Mid,Premium"', allow_blank=True)
    glass = DataValidation(type="list", formula1='"Yes,No"', allow_blank=True)
    color.add(f"B5:B{last_row}")
    tier.add(f"C5:C{last_row}")
    glass.add(f"D5:D{last_row}")
    ws.add_data_validation(color)
    ws.add_data_validation(tier)
    ws.add_data_validation(glass)
    warning = FormulaRule(
        formula=['AND(V5<>"",V5<>"Bottle only")'],
        fill=PatternFill("solid", fgColor="F8E2B0"),
        font=Font(name="Calibri", size=12, color="1A1014"),
    )
    ws.conditional_formatting.add(f"V5:V{last_row}", warning)
    style_header(ws)
    ws.auto_filter.ref = f"A4:V{last_row}"


def month_formulas(col: str) -> dict[str, str]:
    return {
        f"{col}9": f'=IF(OR({col}3="",{col}4="",{col}5=""),"",{col}3+{col}4-{col}5)',
        f"{col}10": f'=IF(OR({col}9="",{col}6="",{col}6=0),"",{col}9/{col}6)',
        f"{col}11": f'=IF(OR({col}6="",{col}7=""),"",{col}6*{col}7)',
        f"{col}12": f'=IF(OR({col}9="",{col}11=""),"",{col}9-{col}11)',
    }


def build() -> Workbook:
    wb = Workbook()
    start = wb.active
    start.title = "Start here"
    settings = wb.create_sheet("Settings")
    example = wb.create_sheet("Example")
    wines = wb.create_sheet("Wine list")
    month = wb.create_sheet("This month")

    start.sheet_properties.tabColor = "C9A227"
    settings.sheet_properties.tabColor = "8AA0B4"
    example.sheet_properties.tabColor = "2E7D4F"
    wines.sheet_properties.tabColor = NAVY
    month.sheet_properties.tabColor = NAVY

    lines = [
        (1, "Wine List Sheet", TITLE),
        (2, "Price each glass from the invoice, then see what last month's wine cost.", BODY),
        (4, "How to use it", Font(name="Calibri", size=16, bold=True, color=NAVY)),
        (5, "1. On Settings, keep the targets or type your own. House starts at 25%, mid at 28%, premium at 32%. Type 25% with the percent sign, not 25.", BODY),
        (6, "2. On Example, a house cabernet with an $11 cost is a $10 glass. That is the check.", BODY),
        (7, "3. On Wine list, type your wines in the yellow cells. Start at row 5.", BODY),
        (8, "4. Read the green cells. Those are the glass price and the bottle price to print.", BODY),
        (9, "5. On This month, use the Your month column. Wine used is the start, plus what you bought, minus what is left.", BODY),
        (10, "6. A positive number on dollars apart means the month cost more than your target.", BODY),
        (12, "Yellow cells are yours. Gray cells are formulas. Do not type in gray cells.", BODY),
        (13, "Leave Pours (optional) blank to use Settings. Type a number when one wine pours differently. Sparkling uses 4 glasses unless you type a number.", BODY),
        (14, "Color is Red, White, Rosé, or Sparkling. Tier is House, Mid, or Premium. By the glass is Yes or No.", BODY),
        (15, "Google Sheets: File, Import, Upload, then choose this file.", BODY),
        (17, "Not included: menu design, a cellar count, a register connection, or someone to type the list for you.", BODY),
        (18, "One business may use this file. Do not resell it or post it for other people to copy.", BODY),
        (19, "This is a calculator. It is not bookkeeping advice or tax advice.", BODY),
        (20, "If the file will not open, email info@decantiwine.com.", BODY),
    ]
    start.column_dimensions["A"].width = 108
    for row, value, font in lines:
        cell = start.cell(row, 1, value)
        cell.font = font
        cell.alignment = LEFT
        start.row_dimensions[row].height = 22 if row > 2 else 28
    start.row_dimensions[1].height = 32
    start.sheet_view.showGridLines = False
    start.page_setup.fitToWidth = 1
    start.page_setup.fitToHeight = 1
    start.sheet_properties.pageSetUpPr.fitToPage = True
    start.print_options.horizontalCentered = True
    start.page_setup.orientation = "portrait"
    start.oddFooter.center.text = "Wine List Sheet"

    settings["A1"] = "Settings"
    settings["A1"].font = TITLE
    settings["A2"] = "These numbers feed Example and Wine list. Type a percent as 25%, with the percent sign."
    settings["A2"].font = HINT
    labels = [
        (3, "Glasses you expect to sell from a still bottle", 4.5, "0.0"),
        (4, "Glasses you expect to sell from a sparkling bottle", 4, "0.0"),
        (5, "Bottle price multiple", 3, "0.0"),
        (6, "House target pour cost", 0.25, "0%"),
        (7, "Mid target pour cost", 0.28, "0%"),
        (8, "Premium target pour cost", 0.32, "0%"),
    ]
    settings.column_dimensions["A"].width = 62
    settings.column_dimensions["B"].width = 16
    for row, label, value, fmt in labels:
        settings.cell(row, 1, label).font = BODY
        cell = settings.cell(row, 2, value)
        cell.font = Font(name="Calibri", size=12, bold=True, color="1A1014")
        cell.fill = FILL_INPUT
        cell.number_format = fmt
        cell.alignment = Alignment(horizontal="center")
    settings.row_dimensions[1].height = 32
    settings.sheet_view.showGridLines = False
    settings.page_setup.orientation = "portrait"
    settings.page_setup.fitToWidth = 1
    settings.page_setup.fitToHeight = 1
    settings.sheet_properties.pageSetUpPr.fitToPage = True
    settings.print_title_rows = "1:2"
    settings.oddFooter.left.text = "Yellow cells change the whole workbook."

    write_list_sheet(example, 10, EXAMPLES)
    write_list_sheet(wines, 64, None)

    month["A1"] = "This month"
    month["A1"].font = TITLE
    month["B1"] = "Example"
    month["C1"] = "Your month"
    month["A2"] = "Example numbers are filled in. Type yours in the yellow column. The sample is $140 over a 28% target."
    month["A2"].font = HINT
    month.merge_cells("A2:C2")
    month["A3"] = "Wine on hand at the start ($)"
    month["A4"] = "Wine you bought ($)"
    month["A5"] = "Wine on hand at the end ($)"
    month["A6"] = "Wine sales ($)"
    month["A7"] = "Target pour cost"
    month["A9"] = "Wine used"
    month["A10"] = "Actual pour cost"
    month["A11"] = "Spend at your target"
    month["A12"] = "Dollars apart from target"
    month["A14"] = "A positive number means the month cost more than the target. A negative number means it cost less."
    month["A14"].font = HINT
    month["B3"] = 4200
    month["B4"] = 3100
    month["B5"] = 3800
    month["B6"] = 12000
    month["B7"] = 0.28
    for col in (2, 3):
        month.cell(1, col).font = Font(name="Calibri", size=14, bold=True, color=NAVY)
        month.cell(1, col).alignment = Alignment(horizontal="center")
    for row in range(3, 8):
        month.cell(row, 1).font = BODY
        for col, fill in ((2, FILL_SAMPLE), (3, FILL_INPUT)):
            cell = month.cell(row, col)
            cell.font = BODY
            cell.fill = fill
            cell.number_format = '"$"#,##0.00' if row < 7 else "0%"
    for col in ("B", "C"):
        for ref, formula in month_formulas(col).items():
            cell = month[ref]
            cell.value = formula
            cell.font = BODY
            cell.fill = FILL_FORMULA
    for col in (2, 3):
        month.cell(9, col).number_format = '"$"#,##0.00'
        month.cell(10, col).number_format = "0.0%"
        month.cell(11, col).number_format = '"$"#,##0.00'
        month.cell(12, col).number_format = '"$"#,##0.00'
    for row in (9, 10, 11, 12, 14):
        month.cell(row, 1).font = BODY if row != 14 else HINT
    month.column_dimensions["A"].width = 42
    month.column_dimensions["B"].width = 18
    month.column_dimensions["C"].width = 18
    month.row_dimensions[1].height = 32
    month.sheet_view.showGridLines = False
    month.freeze_panes = "A3"
    month.page_setup.orientation = "portrait"
    month.page_setup.fitToWidth = 1
    month.page_setup.fitToHeight = 1
    month.sheet_properties.pageSetUpPr.fitToPage = True
    month.print_title_rows = "1:2"
    month.page_margins.left = 0.6
    month.page_margins.right = 0.6
    month.oddFooter.left.text = "Positive dollars apart means you spent more than the target."

    wb.calculation.calcMode = "auto"
    wb.calculation.fullCalcOnLoad = True
    wb.properties.title = "Wine List Sheet"
    wb.properties.creator = "Decanti"
    wb.properties.subject = "Restaurant wine list prices and last month's wine cost"
    return wb


def main() -> None:
    wb = build()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUT)
    check = __import__("openpyxl").load_workbook(OUT)
    assert check["Settings"]["B3"].value == 4.5
    assert check["Settings"]["B6"].value == 0.25
    assert str(check["Example"]["J5"].value).startswith("=IF(OR(I5=\"\",D5=\"No\"),\"\",ROUNDUP")
    assert check["Example"]["A5"].value == "House Cabernet"
    assert check["Example"]["E5"].value == 11
    assert "Bottle only" in str(check["Example"]["V5"].value)
    assert check["This month"]["B12"].value == '=IF(OR(B9="",B11=""),"",B9-B11)'
    assert check["Wine list"]["A5"].value is None
    print(OUT)


if __name__ == "__main__":
    main()
