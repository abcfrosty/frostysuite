// Reads the csv files of a Letterboxd export: commas, quotes and line breaks inside of fields.
const readRows = (text: string): string[][] => {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    let start = text.charCodeAt(0) === 0xFEFF ? 1 : 0;

    const endField = () => {
        row.push(field);
        field = '';
    };
    const endRow = () => {
        endField();
        if (row.length > 1 || row[0].trim().length > 0) rows.push(row);
        row = [];
    };

    for (; start < text.length; start++) {
        const char = text[start];
        if (quoted) {
            if (char !== '"') {
                field += char;
            } else if (text[start + 1] === '"') {
                field += '"';
                start++;
            } else {
                quoted = false;
            }
        } else if (char === '"' && field.length === 0) {
            quoted = true;
        } else if (char === ',') {
            endField();
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && text[start + 1] === '\n') start++;
            endRow();
        } else {
            field += char;
        }
    }
    if (field.length > 0 || row.length > 0) endRow();
    return rows;
};

// Every line as an object, by the names in the first line.
const readCsv = (text: string): Record<string, string>[] => {
    const [head = [], ...rows] = readRows(text);
    const names = head.map((name) => name.trim().toLowerCase());
    return rows.map((row) => Object.fromEntries(names.map((name, index) => [name, (row[index] ?? '').trim()])));
};

export { readRows };
export default readCsv;
