"""The words a reader sees on a page, from its HTML — no I/O, standard library only."""

from __future__ import annotations

import re
from html.parser import HTMLParser

_HIDDEN = frozenset({"script", "style", "noscript", "template", "svg"})
_BLOCKS = frozenset({
    "address", "article", "aside", "blockquote", "br", "dd", "div", "dt", "footer", "h1", "h2", "h3", "h4", "h5",
    "h6", "header", "hr", "li", "main", "nav", "ol", "p", "section", "table", "td", "th", "title", "tr", "ul",
})


class _Text(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.title: list[str] = []
        self._hidden: str | None = None
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        if self._hidden is None and tag in _HIDDEN:
            self._hidden = tag
        elif tag == "title":
            self._in_title = True
        if tag in _BLOCKS:
            self.parts.append("\n")
        if tag == "img" and self._hidden is None:
            self.parts.append(f" {dict(attrs).get('alt') or ''} ")

    def handle_startendtag(self, tag, attrs):
        if tag not in _HIDDEN:  # <svg/> hides nothing after it
            self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        if tag == self._hidden:
            self._hidden = None
        elif tag == "title":
            self._in_title = False
        if tag in _BLOCKS:
            self.parts.append("\n")

    def handle_data(self, data):
        if self._hidden is None:
            self.parts.append(re.sub(r"\s+", " ", data))  # a line break in the source is just a space
            if self._in_title:
                self.title.append(data)


def visible_text(html: str) -> tuple[str, str]:
    """(title, text). Text keeps one line per block, so names in neighbouring cells don't join."""
    parser = _Text()
    parser.feed(html)
    parser.close()
    lines = (re.sub(r"\s+", " ", line).strip() for line in "".join(parser.parts).split("\n"))
    return re.sub(r"\s+", " ", "".join(parser.title)).strip(), "\n".join(line for line in lines if line)
