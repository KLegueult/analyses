"""Numérotation permanente des projets et analyses de l'atelier local."""


def initialize(db):
    db.execute("""
        CREATE TABLE IF NOT EXISTS short_ids (
            kind TEXT NOT NULL, number INTEGER NOT NULL CHECK(number > 0),
            project_key TEXT NOT NULL, analysis_key TEXT NOT NULL,
            is_primary INTEGER NOT NULL CHECK(is_primary IN (0,1)),
            PRIMARY KEY(kind, number),
            CHECK((kind='P' AND analysis_key='') OR (kind='A' AND analysis_key!=''))
        )
    """)
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS primary_short_id "
               "ON short_ids(project_key,analysis_key) WHERE is_primary=1")


def issue(db, project_key, analysis_key=""):
    """Appel dans la même transaction d'écriture que la création de l'identité."""
    kind = "A" if analysis_key else "P"
    number = db.execute("SELECT COALESCE(MAX(number),0)+1 FROM short_ids WHERE kind=?", (kind,)).fetchone()[0]
    db.execute("INSERT INTO short_ids(kind,number,project_key,analysis_key,is_primary) VALUES(?,?,?,?,1)",
               (kind, number, project_key, analysis_key))
    return f"{kind}{number:03d}"


def annotate(db, projects):
    refs = {}
    for row in db.execute("SELECT * FROM short_ids ORDER BY is_primary DESC, number"):
        key = row["project_key"], row["analysis_key"]
        refs.setdefault(key, []).append(f'{row["kind"]}{row["number"]:03d}')

    def attach(view, owner, analysis_key=""):
        labels = refs.get((owner, analysis_key)) or [issue(db, owner, analysis_key)]
        view.update(shortId=labels[0], shortAliases=labels[1:])

    # Lors de la première découverte, la numérotation est indépendante du tri de l'accueil.
    for project_id, project in sorted(projects.items()):
        attach(project, project_id)
        for analysis in sorted(project["analyses"], key=lambda row: row["id"]):
            attach(analysis, project_id, analysis["id"])


def absorb(db, old_project, old_analysis, project, analysis):
    """Les numéros de l'entrée absorbée continuent de désigner l'entrée conservée."""
    db.execute("UPDATE short_ids SET project_key=?,analysis_key=?,is_primary=0 "
               "WHERE project_key=? AND analysis_key=?",
               (project, analysis, old_project, old_analysis))


def move_project_analyses(db, old_project, project):
    db.execute("UPDATE short_ids SET project_key=? WHERE project_key=? AND kind='A'", (project, old_project))


def rename_analysis(db, project, old_key, new_key):
    db.execute("UPDATE short_ids SET analysis_key=? WHERE project_key=? AND analysis_key=?",
               (new_key, project, old_key))
