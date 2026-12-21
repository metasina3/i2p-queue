CREATE TABLE public_qr (
	id INTEGER PRIMARY KEY CHECK(id=1),
	revision INTEGER NOT NULL CHECK(revision>0),
	position TEXT NOT NULL CHECK(position IN ('left','center','right')),
	size INTEGER NOT NULL CHECK(size BETWEEN 120 AND 240)
) STRICT;
INSERT INTO public_qr VALUES (1,1,'left',168);
PRAGMA user_version=10;
