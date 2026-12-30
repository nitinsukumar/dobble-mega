"""Some pages give a player's name again in another script. Keep the first, and drop the numbers that tell namesakes apart. Run after 6-fixtures.py. Usage: 7-names.py <data folder>."""
import re
import sqlite3
import sys

d = sqlite3.connect(sys.argv[1] + "/library.db")
for i, name in d.execute("select id, name from player").fetchall():
    plain = re.sub(r"\s*,?\s*(?:Urdu:|\{\{|[\u0600-\u06ff\u0900-\u0dff]).*|\s*\(\d*\)?$", "", name, flags=re.S).strip(" ,")
    if plain and plain != name:
        d.execute("update player set name = ? where id = ?", (plain, i))
d.commit()
