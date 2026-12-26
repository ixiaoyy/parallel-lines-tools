import JSZip from 'jszip';
import type { Total } from './monthly';

const drawing = 'http://schemas.openxmlformats.org/drawingml/2006';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

/** 只给本工具新建的工作簿添加图表。引用固定工作表和数值列，不把用户文本写进 XML。 */
export async function addMonthlyChart(workbook: ArrayBuffer, months: Total[], zh: boolean): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(workbook);
  const sheetPath = 'xl/worksheets/sheet1.xml';
  const sheet = await zip.file(sheetPath)!.async('string');
  const manifest = await zip.file('[Content_Types].xml')!.async('string');
  if (!sheet.includes('</worksheet>') || !manifest.includes('</Types>') ||
      zip.file('xl/worksheets/_rels/sheet1.xml.rels')) throw new Error('chartLayout');

  // 只绘最近 12 个有数据的月份。完整表格与公式不裁剪；缓存使未重算的阅读器也能展示。
  const points = months.slice(-12);
  const start = months.length - points.length + 2;
  const end = months.length + 1;
  const name = zh ? '月度汇总' : 'Monthly';
  const range = (col: string) => "'" + name + "'!$" + col + '$' + start + ':$' + col + '$' + end;
  const cache = (amounts: boolean) => '<c:ptCount val="' + points.length + '"/>' +
    points.map((t, i) => '<c:pt idx="' + i + '"><c:v>' +
      (amounts ? t.cents / 100 : t.month) + '</c:v></c:pt>').join('');

  // 桌面 Excel 对缺少 delete 标记的两条轴按隐藏处理，即使数据源和缓存都正确。
  const chart = xml + `<c:chartSpace xmlns:c="${drawing}/chart" xmlns:a="${drawing}/main">
    <c:chart>
      <c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${zh ? '月度金额（最近 12 期）' : 'Monthly amounts (last 12 periods)'}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>
      <c:plotArea><c:layout/><c:barChart>
        <c:barDir val="col"/><c:grouping val="clustered"/>
        <c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>${zh ? '金额' : 'Amount'}</c:v></c:tx>
          <c:spPr><a:solidFill><a:srgbClr val="2463AC"/></a:solidFill></c:spPr>
          <c:cat><c:strRef><c:f>${range('A')}</c:f><c:strCache>${cache(false)}</c:strCache></c:strRef></c:cat>
          <c:val><c:numRef><c:f>${range('B')}</c:f><c:numCache><c:formatCode>0.00</c:formatCode>${cache(true)}</c:numCache></c:numRef></c:val>
        </c:ser><c:gapWidth val="85"/><c:axId val="1"/><c:axId val="2"/>
      </c:barChart>
      <c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/><c:axPos val="b"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/>
        <c:tickLblPos val="low"/><c:crossAx val="2"/><c:crosses val="autoZero"/>
        <c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:tickLblSkip val="1"/>
      </c:catAx>
      <c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/><c:axPos val="l"/>
        <c:majorGridlines><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>
        <c:numFmt formatCode="#,##0.00" sourceLinked="0"/>
        <c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>
        <c:crossAx val="1"/><c:crosses val="autoZero"/><c:crossBetween val="between"/>
      </c:valAx>
      </c:plotArea><c:plotVisOnly val="1"/>
    </c:chart>
  </c:chartSpace>`;

  const anchor = (col: number, row: number) =>
    `<xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff>`;
  // 常见月报的图表紧接汇总表，首屏即见；超长时间序列把图放在表右侧，避免滚到末尾。
  const chartRow = months.length <= 12 ? months.length + 2 : 1;
  const chartColumn = months.length <= 12 ? 0 : 8;
  const drawingXml = xml + `<xdr:wsDr xmlns:xdr="${drawing}/spreadsheetDrawing" xmlns:a="${drawing}/main">
    <xdr:twoCellAnchor>
      <xdr:from>${anchor(chartColumn, chartRow)}</xdr:from><xdr:to>${anchor(chartColumn ? 20 : 7, chartRow + 18)}</xdr:to>
      <xdr:graphicFrame macro="">
        <xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Monthly"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>
        <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
        <a:graphic><a:graphicData uri="${drawing}/chart"><c:chart xmlns:c="${drawing}/chart" xmlns:r="${rel}" r:id="rId1"/></a:graphicData></a:graphic>
      </xdr:graphicFrame><xdr:clientData/>
    </xdr:twoCellAnchor>
  </xdr:wsDr>`;

  const relationship = (type: string, target: string) =>
    xml + `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`;
  zip.file(sheetPath, sheet.replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>'));
  zip.file('xl/worksheets/_rels/sheet1.xml.rels', relationship('drawing', '../drawings/drawing1.xml'));
  zip.file('xl/drawings/drawing1.xml', drawingXml);
  zip.file('xl/drawings/_rels/drawing1.xml.rels', relationship('chart', '../charts/chart1.xml'));
  zip.file('xl/charts/chart1.xml', chart);
  zip.file('[Content_Types].xml', manifest.replace('</Types>',
    '<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>' +
    '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>'));
  // 报告说明可能有多行，默认的单行单元格会把正文挤到工作表右侧。
  const styles = await zip.file('xl/styles.xml')!.async('string');
  const count = /<cellXfs count="(\d+)">/.exec(styles);
  if (!count) throw new Error('reportStyle');
  const wrap = '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">' +
    '<alignment wrapText="1" vertical="top"/></xf>';
  zip.file('xl/styles.xml', styles.replace(count[0], '<cellXfs count="' + (Number(count[1]) + 1) + '">')
    .replace('</cellXfs>', wrap + '</cellXfs>'));
  const notesPath = 'xl/worksheets/sheet5.xml';
  const notes = await zip.file(notesPath)!.async('string');
  zip.file(notesPath, notes.replace('<c r="B6" ', '<c r="B6" s="' + count[1] + '" '));
  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}
