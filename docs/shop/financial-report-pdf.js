/* Browser-local PDF export. The game's unrounded annual amounts feed the tables. */
const financialReportPdf = (() => {
  const WIDTH = 595.28, HEIGHT = 841.89;
  const LEFT = 33, RIGHT = WIDTH - LEFT, TABLE_WIDTH = RIGHT - LEFT;
  const NUMERIC_LEFT = LEFT + 202, YEAR_COLUMN = (RIGHT - NUMERIC_LEFT) / 5;
  const ROW = 14.5, ROW_BASELINE = 10.2, TABLE_GAP = 18;
  const BODY_SIZE = 9.4, NOTE_SIZE = 8.5, NOTE_LEADING = 11.4;
  const BLUE = "0.780392 0.921569 0.996078";
  const BLACK = "0 0 0";
  const MONEY = new Intl.NumberFormat("ja-JP", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const PERCENT = new Intl.NumberFormat("ja-JP", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const TITLE = "ポーカー屋をつくろう！";
  let encoder;
  const encode = (text) => (encoder ??= new TextEncoder()).encode(text);
  const coordinate = (number) => Number(number.toFixed(3));
  const hex = (value) => value.toString(16).padStart(4, "0").toUpperCase();

  function documentWriter(){
    const objects = [null];
    function reserve(){ return objects.push(null) - 1; }
    function add(value){ const id = reserve(); objects[id] = value; return id; }
    function stream(payload, fields = ""){
      const bytes = typeof payload === "string" ? encode(payload) : payload;
      return add([encode(`<< /Length ${bytes.length}${fields} >>\nstream\n`), bytes, encode("\nendstream")]);
    }
    function finish(catalog, info){
      const parts = [encode("%PDF-1.7\n"), Uint8Array.of(37, 226, 227, 207, 211, 10)];
      let length = parts.reduce((sum, part) => sum + part.length, 0);
      const offsets = ["0000000000 65535 f \n"];
      function append(...chunks){
        for (const chunk of chunks){ parts.push(chunk); length += chunk.length; }
      }
      for (let id = 1; id < objects.length; id++){
        offsets.push(`${String(length).padStart(10, "0")} 00000 n \n`);
        const object = objects[id];
        const bytes = typeof object === "string" ? [encode(object)] : object;
        append(encode(`${id} 0 obj\n`), ...bytes, encode("\nendobj\n"));
      }
      const xref = length;
      append(encode(`xref\n0 ${objects.length}\n${offsets.join("")}trailer\n<< /Size ${objects.length} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
      const pdf = new Uint8Array(length);
      let offset = 0;
      for (const part of parts){ pdf.set(part, offset); offset += part.length; }
      return pdf;
    }
    return { objects, reserve, add, stream, finish };
  }

  function embeddedFont(pdf, font){
    const glyphs = new Map();
    const mapping = new Uint8Array((Object.keys(font.glyphs).length + 1) * 2);
    const widths = [], unicode = [];
    for (const [code, [glyph, width]] of Object.entries(font.glyphs)){
      const cid = widths.length + 1;
      glyphs.set(Number(code), { cid, width });
      mapping[cid * 2] = glyph >> 8;
      mapping[cid * 2 + 1] = glyph & 255;
      widths.push(width);
      unicode.push(`<${hex(cid)}> <${hex(Number(code))}>`);
    }
    const fontData = Uint8Array.from(atob(font.base64), (byte) => byte.charCodeAt(0));
    const filter = font.filtered ? " /Filter /FlateDecode" : "";
    const file = pdf.stream(fontData, ` /Length1 ${font.length ?? fontData.length}${filter}`);
    const name = `FINREP+${font.postScriptName}`;
    const descriptor = pdf.add(`<< /Type /FontDescriptor /FontName /${name} /Flags 6 /FontBBox [${font.bbox.join(" ")}] /ItalicAngle 0 /Ascent ${font.ascent} /Descent ${font.descent} /CapHeight ${font.capHeight} /StemV 85 /FontFile2 ${file} 0 R >>`);
    const gid = pdf.stream(mapping);
    const systemInfo = "/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>";
    const cidFont = pdf.add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} ${systemInfo} /FontDescriptor ${descriptor} 0 R /DW 1000 /W [1 [${widths.join(" ")}]] /CIDToGIDMap ${gid} 0 R >>`);
    const blocks = [];
    for (let offset = 0; offset < unicode.length; offset += 100){
      const entries = unicode.slice(offset, offset + 100);
      blocks.push(`${entries.length} beginbfchar\n${entries.join("\n")}\nendbfchar`);
    }
    const toUnicode = pdf.stream(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /FinancialReportUCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`);
    const id = pdf.add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cidFont} 0 R] /ToUnicode ${toUnicode} 0 R >>`);
    const selected = (text) => Array.from(text, (character) => glyphs.get(character.codePointAt(0)) ?? glyphs.get(63));
    return { id,
      width: (text, size) => selected(text).reduce((sum, { width }) => sum + width, 0) * size / 1000,
      content: (text) => selected(text).map(({ cid }) => hex(cid)).join(""),
    };
  }

  function pageCanvas(font){
    const commands = [];
    function text(value, x, top, size = BODY_SIZE, alignment = "left", maxWidth = Infinity){
      if (!value) return;
      const width = font.width(value, size);
      if (width > maxWidth) size *= maxWidth / width;
      if (alignment !== "left") x -= Math.min(width, maxWidth) * (alignment === "center" ? 0.5 : 1);
      commands.push(`${BLACK} rg BT /F1 ${coordinate(size)} Tf 1 0 0 1 ${coordinate(x)} ${coordinate(HEIGHT - top)} Tm <${font.content(value)}> Tj ET`);
    }
    function line(x1, x2, top, thickness = 0.55){
      const y = coordinate(HEIGHT - top);
      commands.push(`${BLACK} RG ${thickness} w ${coordinate(x1)} ${y} m ${coordinate(x2)} ${y} l S`);
    }
    function fill(x, top, width, height){
      commands.push(`${BLUE} rg ${coordinate(x)} ${coordinate(HEIGHT - top - height)} ${coordinate(width)} ${coordinate(height)} re f`);
    }
    function paragraph(value, x, top, maxWidth){
      let row = "";
      for (const character of value){
        if (row && font.width(row + character, NOTE_SIZE) > maxWidth){
          text(row, x, top, NOTE_SIZE);
          row = "";
          top += NOTE_LEADING;
        }
        row += character;
      }
      text(row, x, top, NOTE_SIZE);
      return top + NOTE_LEADING;
    }
    return { text, line, fill, paragraph, bytes: () => commands.join("\n") };
  }

  function formatAmount(amount, percentage = false){
    if (!Number.isFinite(amount)) return "-";
    const showNegative = amount <= (percentage ? -0.0005 : -0.005);
    return (showNegative ? "△" : "") + (percentage ? PERCENT : MONEY).format(Math.abs(amount));
  }
  const negative = (key) => (year) => Number.isFinite(year[key]) ? -year[key] : null;
  const total = (label, key) => ({ label, key, total: true });
  const section = (label, indent = 0) => ({ label, indent });
  const row = (label, key, indent = 1) => ({ label, key, indent });

  const ASSETS = [
    section("資産の部"), section("流動資産", 1), row("現金及び現金同等物", "cash", 2),
    total("流動資産合計", "cash"), section("非流動資産", 1), section("有形固定資産", 2),
    row("内装（純額）", "fitoutNet", 3), row("卓・設備（純額）", "tablesNet", 3),
    total("有形固定資産合計", "ppeNet"), row("敷金", "deposit", 2),
    total("非流動資産合計", "noncurrentAssets"), total("資産合計", "assets"),
  ];
  const LIABILITIES = [
    null,
    section("負債の部"), row("借入金", "debt"), row("支払不足", "cashShortfall"), total("負債合計", "liabilities"),
    null,
    section("資本の部"), row("資本金", "capital"), row("利益剰余金", "retainedEarnings"),
    total("資本合計", "equity"), total("負債及び資本合計", "liabilitiesEquity"),
  ];
  const PROFIT = [
    section("営業区分"), row("売上高", "sales"), row("売上原価", "cogs"), total("売上総利益", "grossProfit"),
    row("その他の営業収益", "otherOperatingIncome"), section("営業費用", 1),
    row("人件費", "payroll", 2), row("家賃", "rent", 2), row("その他の営業費用", "otherOpEx", 2),
    total("営業費用合計（減価償却前）", "operatingExpenses"),
    row("EBITDA", "ebitda"), { ...row("EBITDAマージン", "ebitdaMargin"), percentage: true },
    row("減価償却費", "depreciation"),
    total("営業利益又は営業損失（△）", "operatingProfit"),
    section("投資区分"), row("投資損益", "investingIncome"), total("金融・法人所得税前利益又は損失（△）", "profitBeforeFinancing"),
    section("財務区分"), row("金融費用", "financingCosts"), total("税引前利益又は損失（△）", "pretaxProfit"),
    row("法人所得税費用", "incomeTax"), total("当期純利益又は当期純損失（△）", "netIncome"),
  ];
  const COMPREHENSIVE = [
    row("当期純利益又は当期純損失（△）", "netIncome", 0),
    row("その他の包括利益", "otherComprehensiveIncome"),
    total("包括利益又は包括損失（△）", "comprehensiveIncome"),
  ];
  const CASH = [
    section("営業活動によるキャッシュ・フロー"), row("営業利益又は営業損失（△）", "operatingProfit"),
    row("減価償却費", "depreciation"), row("支払不足の増減額（△は減少）", "cashShortfallChange"),
    total("小計", ({ operatingCashFlow, taxPaid }) => Number.isFinite(operatingCashFlow) && Number.isFinite(taxPaid) ? operatingCashFlow + taxPaid : null),
    row("法人所得税の支払額", negative("taxPaid")), total("営業活動によるキャッシュ・フロー", "operatingCashFlow"),
    null,
    section("投資活動によるキャッシュ・フロー"),
    row("投資活動によるその他の入出金", (year) => year.investmentCash ?? year.investingIncome),
    row("有形固定資産の取得による支出", negative("capex")), row("敷金の差入による支出", negative("depositPaid")),
    row("敷金の回収による収入", "depositRefund"), total("投資活動によるキャッシュ・フロー", "investingCashFlow"),
    null,
    section("財務活動によるキャッシュ・フロー"), row("出資による収入", "contributions"),
    row("借入れによる収入", "borrowings"), row("借入金の返済による支出", negative("repayments")),
    row("利息の支払額", negative("interestPaid")), total("財務活動によるキャッシュ・フロー", "financingCashFlow"),
    total("現金及び現金同等物の増減額（△は減少）", "cashChange"),
    row("現金及び現金同等物の期首残高", "cashStart", 0), total("現金及び現金同等物の期末残高", "cashEnd"),
  ];

  function annualTable(canvas, years, title, rows, titleTop){
    const start = titleTop + 6;
    canvas.text(title, LEFT, titleTop, 10.2);
    canvas.text("（単位：万円）", RIGHT - 2, titleTop, 8.5, "right");
    canvas.line(LEFT, RIGHT, start, 1.2);
    for (const [index, year] of years.entries()){
      const center = NUMERIC_LEFT + YEAR_COLUMN * (index + 0.5);
      canvas.text(`第${index + 1}期`, center, start + 10, 9.1, "center");
      const period = year.months ? `${year.months}か月` : "未到達";
      canvas.text(period, center, start + 19, 8.2, "center");
    }
    let top = start + 23, visibleRows = 0;
    for (const entry of rows){
      if (!entry){
        top += ROW;
        continue;
      }
      const { label, key, indent = 0, percentage } = entry;
      if (visibleRows % 2 === 0) canvas.fill(LEFT, top, TABLE_WIDTH, ROW);
      if (visibleRows === 0) canvas.line(LEFT, RIGHT, top);
      if (entry.total) canvas.line(NUMERIC_LEFT, RIGHT, top);
      const labelX = LEFT + 5 + indent * 8;
      canvas.text(label, labelX, top + ROW_BASELINE, BODY_SIZE, "left", NUMERIC_LEFT - labelX - 3);
      if (key) for (const [column, year] of years.entries()){
        if (!year.months) continue;
        const amount = typeof key === "function" ? key(year) : year[key];
        const valueX = NUMERIC_LEFT + YEAR_COLUMN * (column + 1) - 3;
        canvas.text(formatAmount(amount, percentage), valueX, top + ROW_BASELINE, BODY_SIZE, "right", YEAR_COLUMN - 6);
      }
      top += ROW;
      visibleRows += 1;
    }
    canvas.line(NUMERIC_LEFT, RIGHT, top);
    return top;
  }

  function notes(canvas, { policy = {}, legacy }, top){
    const { fitoutLifeMonths, tableLifeMonths, residualValue } = policy;
    canvas.text("【注記事項】", LEFT, top, 10.2);
    let y = top + 14;
    const note = (value) => { y = canvas.paragraph(value, LEFT + 5, y, TABLE_WIDTH - 10); };
    note("IFRS 18・IAS 7の表示区分に沿ったゲーム内の決算書です。期中は実績月数を表示します。");
    note("金額は万円。合計は丸め前の金額を使用。貸借対照表は各期末の残高です。");
    if ([fitoutLifeMonths, tableLifeMonths, residualValue].every(Number.isFinite)){
      note(`減価償却は使用可能月から定額法。内装${fitoutLifeMonths}か月、卓・設備${tableLifeMonths}か月、残存価額${residualValue}万円。`);
    }
    note("家賃は発生月に費用計上。借入金の返済期限はゲーム内で設定されていません。");
    note("資金不足で終了した場合、現金不足額を負債の支払不足に計上します。");
    note("EBITDAは営業利益と減価償却費の合計。マージンは売上高に対する比率です。");
    note("その他の包括利益の該当取引がないため、包括利益と当期純利益は同額です。");
    note("金額欄の「-」は記録を取得できない項目、空欄は未到達期を示します。");
    if (legacy) note("旧セーブから再開したため、一部の科目は実績を取得できません。");
  }

  function exitTable(canvas, exit = {}, titleTop){
    canvas.text("（ゲーム終了時の手取り）", LEFT, titleTop, 10.2);
    if (["売却", "資金不足", "逮捕"].includes(exit.label)){
      canvas.text(`終了事由　${exit.label}`, LEFT + 142, titleTop, NOTE_SIZE);
    }
    canvas.text("（単位：万円）", RIGHT - 2, titleTop, NOTE_SIZE, "right");
    const amounts = [
      ["最終期末のゲーム内手元資金", exit.cashAtReportClose],
      ["期末後から終了までの資金増減", exit.postCloseCashChange],
      ["終了時点のゲーム内手元資金", exit.cash],
      ["売却代金", exit.sale],
      ["終了時点の借入残高", negative("debt")(exit)],
      ["没収額", negative("penalty")(exit)],
      ["オーナーの最終手取り", exit.takeHome],
    ];
    let top = titleTop + 6;
    canvas.line(LEFT, RIGHT, top, 1.2);
    for (const [index, [label, amount]] of amounts.entries()){
      if (index % 2 === 0) canvas.fill(LEFT, top, TABLE_WIDTH, ROW);
      if (index === amounts.length - 1) canvas.line(RIGHT - 75, RIGHT, top);
      canvas.text(label, LEFT + 5, top + ROW_BASELINE);
      canvas.text(formatAmount(amount), RIGHT - 3, top + ROW_BASELINE, BODY_SIZE, "right", 69);
      top += ROW;
    }
    canvas.line(RIGHT - 75, RIGHT, top);
    return top;
  }

  function build(annual, fontData){
    const pdf = documentWriter();
    const catalog = pdf.reserve(), pages = pdf.reserve();
    const font = embeddedFont(pdf, fontData);
    const info = pdf.add(`<< /Title <FEFF${Array.from("ポーカー屋の財務諸表", (character) => hex(character.charCodeAt(0))).join("")}> >>`);
    const first = pageCanvas(font), second = pageCanvas(font), tableTop = 48;
    first.text("1【財務諸表等】", LEFT, 28, 11);
    first.text("（1）【財務諸表】", LEFT + 95, 28, 8.7);

    const balanceEnd = annualTable(first, annual.years, "①【貸借対照表】", [...ASSETS, ...LIABILITIES], tableTop);
    annualTable(first, annual.years, "②【損益計算書】", PROFIT, balanceEnd + TABLE_GAP);

    const comprehensiveEnd = annualTable(second, annual.years, "【包括利益計算書】", COMPREHENSIVE, tableTop);
    const cashEnd = annualTable(second, annual.years, "③【キャッシュ・フロー計算書】", CASH, comprehensiveEnd + TABLE_GAP);
    const exitEnd = exitTable(second, annual.exit, cashEnd + TABLE_GAP);
    notes(second, annual, exitEnd + TABLE_GAP);

    const pageIds = [first, second].map((canvas, index) => {
      canvas.text(`${TITLE}　ゲーム内決算書`, RIGHT, 28, 8.7, "right");
      canvas.text(`${index + 1}/2`, WIDTH / 2, HEIGHT - 24, 8, "center");
      const body = pdf.stream(canvas.bytes());
      return pdf.add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /F1 ${font.id} 0 R >> >> /Contents ${body} 0 R >>`);
    });
    pdf.objects[catalog] = `<< /Type /Catalog /Pages ${pages} 0 R /Lang (ja-JP) >>`;
    pdf.objects[pages] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`;
    return pdf.finish(catalog, info);
  }

  function open(bytes){
    const tab = window.open("about:blank", "_blank");
    if (!tab) return false;
    let url;
    try {
      tab.opener = null;
      url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      tab.location.replace(url);
    } catch (error){
      if (url) URL.revokeObjectURL(url);
      tab.close();
      throw error;
    }
    const cleanup = setInterval(() => {
      if (!tab.closed) return;
      clearInterval(cleanup);
      URL.revokeObjectURL(url);
    }, 2000);
    return true;
  }
  return { build, open };
})();

function buildFinancialReportPdf(report){
  return financialReportPdf.build(buildAnnualFinancialReport(report), FINANCIAL_PDF_FONT);
}

function openFinancialReport(report){
  return financialReportPdf.open(buildFinancialReportPdf(report));
}
