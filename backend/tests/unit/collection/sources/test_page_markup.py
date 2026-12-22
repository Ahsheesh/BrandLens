from app.collection.sources.page_markup import detail_links, header_directives, read_markup

HTML = """<head><meta name="Robots" content="NoIndex, max-snippet: 0">
<script type="application/ld+json">{"@graph": [{"@type": "WebSite", "publisher": {"@type": "Store", "name": "A"}}]}</script>
<script type="application/ld+json">{"@type": "Store",}</script></head>
<div itemscope itemtype="https://schema.org/LocalBusiness"></div>
<a href="/contact#map">Contact <b>us</b></a><a href="https://other.example/contact">Contact</a><a href="/menu">Menu</a>
<a href="javascript:contact()">Contact</a><a href="http://[bad/contact">Contact</a><a href="/x">संपर्क</a>"""


def test_reads_nested_markup_and_counts_broken_blocks():
    found = read_markup(HTML)
    assert [i["@type"] for i in found.json_ld] == ["WebSite", "Store"] and found.broken_json_ld == 1
    assert found.microdata_types == ["LocalBusiness"] and found.directives == {"noindex", "max-snippet:0"}
    assert detail_links(found, "https://a.example/", 3) == ["https://a.example/contact", "https://a.example/x"]


def test_deeply_nested_markup_does_not_raise():
    read_markup('<script type="application/ld+json">' + "[" * 200_000 + "</script>")


def test_a_header_rule_for_one_crawler_is_not_a_rule_for_all():
    assert header_directives({"x-robots-tag": "noindex, nofollow"}) == {"noindex", "nofollow"}
    assert header_directives({"X-Robots-Tag": "googlebot: noindex, nofollow"}) == set()
