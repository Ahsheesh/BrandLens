from app.collection.sources.page_text import visible_text


def test_scripts_and_styles_are_not_visible():
    html = "<title>Best &amp; tasty</title><style>x</style><p>Ashok</p><script>'Gajanan'</script><noscript>Goli</noscript>"
    assert visible_text(html) == ("Best & tasty", "Best & tasty\nAshok")


def test_neighbouring_cells_do_not_join():
    assert visible_text("<tr><td>Ashok</td><td>Vada</td></tr>")[1] == "Ashok\nVada"


def test_inline_tags_do_not_split_a_name():
    assert visible_text("<p><b>Gajanan</b> Vada\n Pav</p>")[1] == "Gajanan Vada Pav"


def test_image_text_counts():
    assert visible_text('<img alt="Ashok Vada Pav">')[1] == "Ashok Vada Pav"


def test_self_closing_hidden_tag_hides_nothing_after_it():
    assert visible_text("<svg/><p>Ashok</p>")[1] == "Ashok"
