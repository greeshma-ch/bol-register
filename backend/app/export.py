"""Excel export with formula-injection protection."""

from __future__ import annotations

import io
import re
from datetime import datetime
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

from .schemas import ExtractionRecord


# Characters that trigger formula injection in Excel
_FORMULA_CHARS = {"=", "+", "-", "@", "\t", "\r", "\n"}


def sanitize_cell(value: Any) -> Any:
    """Prefix strings starting with formula-trigger characters with an apostrophe."""
    if isinstance(value, str) and len(value) > 0 and value[0] in _FORMULA_CHARS:
        return "'" + value
    return value


COLUMNS = [
    "Visit Date", "Name", "Category", "Month/Age", "Weight (kg)", "Height (cm)",
    "BP Status", "Symptoms", "Supplement", "Referral", "Next Visit", "Status"
]


def record_to_row(rec: ExtractionRecord, visit_date: str = "", status: str = "") -> list:
    """Convert an ExtractionRecord to a row for the spreadsheet."""
    month_age = ""
    if rec.pregnancy_month is not None:
        month_age = f"{rec.pregnancy_month} months (pregnant)"
    elif rec.age_months is not None:
        month_age = f"{rec.age_months} months"

    symptoms = ", ".join(rec.symptoms) if rec.symptoms else ""
    supplements = ", ".join(
        f"{s.type}" + (f" x{s.quantity}" if s.quantity else "")
        for s in rec.supplements
    ) if rec.supplements else ""
    referral = ""
    if rec.referral and rec.referral.referred:
        referral = f"Yes" + (f" → {rec.referral.to}" if rec.referral.to else "")

    return [
        sanitize_cell(visit_date),
        sanitize_cell(rec.beneficiary_name or ""),
        sanitize_cell(rec.category or ""),
        sanitize_cell(month_age),
        rec.weight_kg,
        rec.height_cm,
        sanitize_cell(rec.bp_status or ""),
        sanitize_cell(symptoms),
        sanitize_cell(supplements),
        sanitize_cell(referral),
        sanitize_cell(rec.next_visit_date or ""),
        sanitize_cell(status),
    ]


def export_xlsx(rows: list[dict]) -> bytes:
    """Generate an Excel file from row dicts. Returns bytes."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Register"

    # Header style
    header_fill = PatternFill(start_color="4F46E5", end_color="4F46E5", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True, size=11)

    for col_idx, col_name in enumerate(COLUMNS, 1):
        cell = ws.cell(row=1, column=col_idx, value=col_name)
        cell.fill = header_fill
        cell.font = header_font

    # Data rows
    for row_idx, row_data in enumerate(rows, 2):
        values = [
            sanitize_cell(row_data.get("visit_date", "")),
            sanitize_cell(row_data.get("name", "")),
            sanitize_cell(row_data.get("category", "")),
            sanitize_cell(row_data.get("month_age", "")),
            row_data.get("weight_kg"),
            row_data.get("height_cm"),
            sanitize_cell(row_data.get("bp_status", "")),
            sanitize_cell(row_data.get("symptoms", "")),
            sanitize_cell(row_data.get("supplement", "")),
            sanitize_cell(row_data.get("referral", "")),
            sanitize_cell(row_data.get("next_visit", "")),
            sanitize_cell(row_data.get("status", "")),
        ]
        for col_idx, val in enumerate(values, 1):
            ws.cell(row=row_idx, column=col_idx, value=val)

    # Auto-width columns
    for col in ws.columns:
        max_len = 0
        for cell in col:
            if cell.value:
                max_len = max(max_len, len(str(cell.value)))
        ws.column_dimensions[col[0].column_letter].width = min(max_len + 2, 30)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
