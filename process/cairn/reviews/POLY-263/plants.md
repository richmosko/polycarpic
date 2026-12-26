# POLY-263: planted faults

`python3 -I .claude/skills/testing/scripts/plant_fault.py --timeout 900 --plants process/cairn/reviews/POLY-263/plants.json`. Each row rebuilds the web app with the fault in it before its page test runs. Rows 1 to 3 ran on `dbc27087a`, row 4 on `ecb5b8152`; every run exit 0:

```
CAUGHT    quick category: choosing the current category opens the confirm
CAUGHT    journal row: only the cells are tinted
CAUGHT    picker: the text runs under the search icon
CAUGHT    journal row: the hover colour shows in the lit row's gaps
```

The first three tests were committed red first (`4a909aec5`: four of four fail on main's code, the search icon at two widths). The hover check was added with its fix; its planted fault is the proof it can fail.
