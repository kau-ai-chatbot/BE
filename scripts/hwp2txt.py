"""구형 HWP 파일의 텍스트를 표준출력(UTF-8)으로 내보낸다. 사용법: python hwp2txt.py 파일.hwp

pyhwp의 hwp5txt는 표를 "<표>"로만 출력하고 내용을 버린다. 공지의 일정과 자격은
대부분 표에 있으므로, pyhwp가 만든 XML을 직접 읽어 표와 글상자의 글자까지 꺼낸다.
"""
import io
import sys
import xml.etree.ElementTree as ET
from contextlib import closing

from hwp5.xmlmodel import Hwp5File


def walk(node, out, in_cell):
    if node.tag == "Text":
        out.append(node.text or "")
        return
    if node.tag == "ControlChar":
        out.append(" ")
        return
    if node.tag == "TableControl" and not in_cell:
        out.append("\n")
    for child in node:
        walk(child, out, in_cell or node.tag == "TableCell")
    if node.tag == "TableCell":
        out.append(" | ")
    elif node.tag == "TableRow":
        out.append("\n")
    elif node.tag == "Paragraph":
        out.append(" " if in_cell else "\n")


def main():
    buf = io.BytesIO()
    with closing(Hwp5File(sys.argv[1])) as hwp:
        hwp.xmlevents(embedbin=False).dump(buf)
    out = []
    for body in ET.fromstring(buf.getvalue()).iter("BodyText"):
        walk(body, out, False)
    sys.stdout.write("".join(out))


if __name__ == "__main__":
    main()
