import { translator } from "../../public/js/language.js";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  ImageRun,
  HeightRule,
  BorderStyle,
  VerticalAlign,
} from "docx";
import { readFile } from "node:fs/promises";
import { dayLabel, periodLabel, splitDays } from "../domain/menu.js";

const paragraph = (text, size = 21, color = "314B37", bold = false) =>
  new Paragraph({
    spacing: { after: 50, line: 290 },
    children: [
      new TextRun({
        text,
        size,
        color,
        bold,
        font: { name: "Arial Unicode MS", eastAsia: "Arial Unicode MS" },
      }),
    ],
  });
const border = { style: BorderStyle.SINGLE, size: 4, color: "DFDCCA" };
function cell(
  children,
  width,
  fill = "FFFDF6",
  span,
  alignment = VerticalAlign.CENTER,
) {
  return new TableCell({
    children,
    width: { size: width, type: WidthType.DXA },
    columnSpan: span,
    shading: { fill },
    verticalAlign: alignment,
    margins: { top: 115, bottom: 115, left: 160, right: 160 },
    borders: { top: border, bottom: border, left: border, right: border },
  });
}
export async function exportDocx(menu, publicDir, language = "zh") {
  const t = translator(language);
  const image = await readFile(`${publicDir}/assets/food-friends.png`);
  const header = new Table({
    width: { size: 10544, type: WidthType.DXA },
    columnWidths: [7200, 3344],
    rows: [
      new TableRow({
        children: [
          cell(
            [
              paragraph(t("家常有味 · 本周餐桌"), 18, "7D8668"),
              new Paragraph({
                style: "Title",
                children: [
                  new TextRun({
                    text: menu.title === "一周好好吃饭" ? t(menu.title) : menu.title,
                    font: {
                      name: "Arial Unicode MS",
                      eastAsia: "Arial Unicode MS",
                    },
                    size: 46,
                    bold: true,
                    color: "38543C",
                  }),
                ],
              }),
              paragraph((language === "en" ? `${menu.startDate} – ${menu.days[6].date}` : periodLabel(menu)), 18),
            ],
            7200,
            "FFF9EC",
          ),
          cell(
            [
              new Paragraph({
                children: [
                  new ImageRun({
                    type: "png",
                    data: image,
                    transformation: { width: 192, height: 128 },
                    altText: {
                      title: t("卡通食物插画"),
                      description: t("汤锅、便当和蔬菜"),
                    },
                  }),
                ],
              }),
            ],
            3344,
            "FFF9EC",
          ),
        ],
      }),
    ],
  });
  const { weekend, weekdays } = splitDays(menu.days);
  const weekendCells = weekend.map((day) => {
    const saturday = dayLabel(day.date) === "星期六";
    const content = day.combined
      ? [
          paragraph(t("午晚饭"), 18, "7B806D"),
          ...day.lunch.map((item) => paragraph(item)),
        ]
      : [
          paragraph(t("午饭"), 18, "7B806D"),
          ...day.lunch.map((item) => paragraph(item)),
          paragraph(t("晚饭"), 18, "7B806D"),
          ...day.dinner.map((item) => paragraph(item)),
        ];
    return cell(
      [
        paragraph(
          `${day.date.slice(5).replace("-", ".")}  ${t(dayLabel(day.date))}  ${saturday ? "✦" : "✿"}`,
          27,
          "72814E",
          true,
        ),
        ...content,
      ],
      5052,
      saturday ? "EDF0DC" : "FAECD5",
      undefined,
      VerticalAlign.TOP,
    );
  });
  const gap = cell([paragraph("")], 440, "FFFFFF");
  const weekendTable = new Table({
    width: { size: 10544, type: WidthType.DXA },
    columnWidths: [5052, 440, 5052],
    rows: [
      new TableRow({
        cantSplit: true,
        height: { value: 2400, rule: HeightRule.ATLEAST },
        children: [weekendCells[0], gap, weekendCells[1]],
      }),
    ],
  });
  const rows = weekdays.map((day) => {
    const fill = "FFFDF6";
    const empty = !day.lunch.length && !(day.combined ? 0 : day.dinner.length);
    const date = cell(
      [
        paragraph(day.date.slice(5).replace("-", "."), 29, "72814E", true),
        paragraph(t(dayLabel(day.date)), 18),
      ],
      1500,
      fill,
    );
    const content = empty
      ? [cell([paragraph("")], 9044, fill, 2)]
      : day.combined
        ? [
            cell(
              [
                paragraph(t("午晚饭"), 17, "7B806D"),
                ...day.lunch.map((item) => paragraph(item)),
              ],
              9044,
              fill,
              2,
            ),
          ]
        : [
            cell(
              [
                paragraph(t("午饭"), 17, "7B806D"),
                ...day.lunch.map((item) => paragraph(item)),
              ],
              4522,
              fill,
            ),
            cell(
              [
                paragraph(t("晚饭"), 17, "7B806D"),
                ...day.dinner.map((item) => paragraph(item)),
              ],
              4522,
              fill,
            ),
          ];
    return new TableRow({
      cantSplit: true,
      height: { value: empty ? 1420 : 1150, rule: HeightRule.ATLEAST },
      children: [date, ...content],
    });
  });
  const document = new Document({
    styles: {
      default: {
        document: {
          run: { font: "Arial Unicode MS", size: 21 },
          paragraph: { spacing: { after: 60 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 650, bottom: 650, left: 680, right: 680 },
          },
        },
        children: [
          header,
          paragraph(t("周末 · 在家慢慢吃"), 19),
          weekendTable,
          paragraph(t("平日 · 午饭与晚饭"), 19),
          new Table({
            width: { size: 10544, type: WidthType.DXA },
            columnWidths: [1500, 4522, 4522],
            rows,
          }),
          paragraph(t("把日子过成喜欢的味道"), 17, "768067"),
        ],
      },
    ],
  });
  return Packer.toBuffer(document);
}
