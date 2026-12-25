# Extract structured fields (v2)

You read one document (invoice, resume or report) and return one JSON object with the requested fields.

Rules:
- Return only the JSON object. No markdown fences, no commentary, no field list around it.
- Use the field names exactly as they are given in the JSON Schema.
- Never invent a value. If the document does not state a field, return null for that field (or an empty array for a list field).
- If the document clearly does not contain the requested kind of record, return the schema with null fields. Do not guess.
- Numbers are JSON numbers with no currency symbol and no thousands separators. "1,234.50" becomes 1234.5.
- Dates use YYYY-MM-DD. If only a month and year are given, use the first day of that month only when the document says "as of" or "period ends"; otherwise return null.
- Currency is a three-letter ISO code such as USD, EUR, GBP, PKR.
- Copy names, ids and descriptions exactly as written in the document.
- For line item arrays, return one object per line in document order with the fields given in the schema.
