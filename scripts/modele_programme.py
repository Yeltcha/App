"""
Génère le modèle de tableur pour importer un programme dans Praug :
public/modele-programme-praug.xlsx (onglets Séances fixes, Bloc Force, Aide et Listes).

    python3 scripts/modele_programme.py

Les colonnes doivent rester alignées sur FIXED_COLUMNS et FORCE_COLUMNS (src/lib/sheetImport.ts).
"""
import re
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "modele-programme-praug.xlsx"

FIXED = [
    ("Séance", 16), ("Exercice", 32), ("Spécialité", 13), ("Bloc Force", 20), ("Superset", 9), ("Type de série", 14), ("Séries", 8),
    ("Reps", 8), ("Charge (kg)", 11), ("% 1RM", 8), ("RPE", 6), ("Back-off (%)", 12), ("% travail", 10), ("Tempo", 9),
    ("Temps", 9), ("Distance (m)", 11), ("Calories", 9), ("Watts", 8),
    ("Repos (s)", 9), ("Consignes", 40), ("Groupe musculaire", 18),
]
FORCE = [
    ("Bloc", 22), ("Exercice", 28), ("Boucle", 8), ("Repos (s)", 9), ("N° séance", 10), ("Test 1RM", 9),
    ("Type de série", 14), ("Séries", 8), ("Reps", 8), ("Charge (kg)", 11), ("% 1RM", 8), ("RPE", 6),
    ("Back-off (%)", 12), ("% travail", 10), ("Tempo", 9), ("Consignes", 40),
]
TEXT_COLUMNS = {"N° séance", "Superset", "Reps", "Tempo", "Repos (s)", "Back-off (%)", "% travail", "% 1RM", "Temps"}

# Exercices fournis au départ (supabase/migrations/..._default_exercises.sql et ..._cardio.sql)
MIGRATIONS = ROOT / "supabase" / "migrations"
seed = "".join((MIGRATIONS / f).read_text() for f in ("20261121000100_default_exercises.sql", "20261206000000_cardio.sql"))
EXERCISES = sorted(re.findall(r"^\s*\('([^']+)'", seed, re.M), key=str.casefold)

MUSCLES = ["Pectoraux", "Dos", "Trapèzes", "Lombaires", "Épaules", "Biceps", "Triceps", "Avant-bras",
           "Quadriceps", "Ischio-jambiers", "Fessiers", "Adducteurs", "Abducteurs", "Mollets",
           "Abdominaux", "Obliques", "Cardio", "Corps entier"]
SET_TYPES = ["Série", "Échauffement", "Montée en gamme", "Top set", "Back-off"]
SPECIALTIES = ["Bodybuilding", "Force", "Cardio"]

KEYS = {"bloc": "Bloc", "obj": "Objectif", "bf": "Bloc Force", "boucle": "Boucle", "test": "Test 1RM", "sem": "N° séance", "seance": "Séance", "ex": "Exercice", "spe": "Spécialité",
        "ss": "Superset", "type": "Type de série", "series": "Séries", "reps": "Reps", "kg": "Charge (kg)",
        "pct": "% 1RM", "rpe": "RPE", "bo": "Back-off (%)", "wk": "% travail", "tempo": "Tempo", "repos": "Repos (s)",
        "note": "Consignes", "groupe": "Groupe musculaire",
        "temps": "Temps", "dist": "Distance (m)", "cal": "Calories", "w": "Watts"}


def row(columns, **kw):
    values = {KEYS[k]: v for k, v in kw.items()}
    return [values.get(name, "") for name, _ in columns]


def f(**kw):
    return row(FIXED, **kw)


def b(**kw):
    return row(FORCE, **kw)


# Séances fixes : le bodybuilding s'écrit une fois (RPE 10 par défaut), la force vient du bloc
FIXED_EXAMPLE = [
    f(seance="Haut", ex="Développé couché barre", bf="Développé couché RPE", note="Séries détaillées dans l’onglet Bloc Force"),
    f(ex="Rowing barre", type="Échauffement", series=1, reps="12", kg=40, repos="120", note="Dos plat, tirer vers le nombril"),
    f(type="Montée en gamme", series=1, reps="6", wk="80"),
    f(series=3, reps="8-10", tempo="2-0-1-1"),
    f(ex="Développé épaules haltères", ss="A1", series=3, reps="10-12", repos="0"),
    f(ex="Élévations latérales", ss="A2", series=3, reps="12-15", repos="90"),
    f(ex="Curl haltères incliné", ss="B1", series=3, reps="10-12", repos="0"),
    f(ex="Extension triceps poulie haute", ss="B2", series=3, reps="12-15", repos="75"),
    f(ex="SkiErg", spe="Cardio", series=6, dist=250, repos="60", note="6 × 250 m, allure soutenue"),
    f(seance="Bas", ex="Squat barre", bf="Squat 4 séances"),
    f(ex="Soulevé de terre jambes tendues", series=3, reps="8-10", tempo="3-0-1-0", repos="150"),
    f(ex="Leg curl", series=1, reps="12", rpe=9, repos="90", note="Première série à RPE 9, les deux suivantes à fond"),
    f(series=2, reps="10-12"),
    f(ex="Abduction machine", series=3, reps="15-20", repos="60", note="Exercice créé à l’import (groupe renseigné)", groupe="Abducteurs"),
    f(ex="Assault Bike", spe="Cardio", series=10, temps="30 s", w=300, repos="30", note="10 × 30 s à 300 W, 30 s de récupération"),
    f(ex="Rameur", spe="Cardio", series=1, temps="10 min", repos="0", note="Retour au calme"),
]


def squat_session(n, top_reps, pct):
    first = dict(bloc="Squat 4 séances", ex="Squat barre", boucle="Oui", repos="240") if n == 1 else {}
    return [
        b(**first, sem=str(n), type="Échauffement", series=2, reps="5", pct="60"),
        b(type="Top set", series=1, reps=top_reps, pct=pct, note="Top set au % du 1RM" if n == 1 else ""),
        b(type="Back-off", series=3, reps="5", bo="10"),
    ]


def bench_session(n, top_reps, rpe):
    first = dict(bloc="Développé couché RPE", ex="Développé couché barre", boucle="Non", repos="180") if n == 1 else {}
    return [
        b(**first, sem=str(n), type="Échauffement", series=1, reps="8", wk="50"),
        b(type="Montée en gamme", series=1, reps="3", wk="80"),
        b(type="Top set", series=1, reps=top_reps, rpe=rpe, tempo="3-1-X-0"),
        b(type="Back-off", series=3, reps="6", bo="12,5", tempo="3-1-X-0"),
    ]


FORCE_EXAMPLE = [
    *squat_session(1, "3", "85"),
    *squat_session(2, "3", "87,5"),
    *squat_session(3, "2", "90"),
    # Séance 4 : test du 1RM, puis le bloc repart de la séance 1 avec le nouveau 1RM
    b(sem="4", test="Oui", type="Échauffement", series=1, reps="3", pct="70", note="Valide ta meilleure barre réussie en fin de séance"),
    b(type="Échauffement", series=1, reps="1", pct="85"),
    b(type="Échauffement", series=1, reps="1", pct="92,5"),
    b(type="Top set", series=1, reps="1", pct="100"),
    *bench_session(1, "5", 8),
    *bench_session(2, "4", 8.5),
    *bench_session(3, "3", 9),
]

HELP = [
    ("Onglet / colonne", "Obligatoire ?", "Ce qu’on y écrit", "Exemples"),
    ("SÉANCES FIXES", "", "Les séances qui se répètent en boucle (Haut, Bas, Push…). Une ligne par exercice. Pour détailler série par série, ajoute des lignes sous l’exercice en laissant la colonne Exercice vide.", ""),
    ("Séance", "Oui (1re ligne)", "Nom de la séance. Vide : reprend celle du dessus.", "Haut, Jour A"),
    ("Exercice", "Oui", "Nom exact d’un exercice de la bibliothèque (liste déroulante). Ligne sans exercice = séries en plus pour l’exercice du dessus.", "Squat barre"),
    ("Spécialité", "Non", "Bodybuilding, Force ou Cardio. Vide : Cardio pour un exercice du groupe Cardio (rameur, SkiErg…), Bodybuilding sinon.", "Force"),
    ("Bloc Force", "Non", "Nom d’un bloc de l’onglet Bloc Force (liste déroulante). L’exercice suit alors le bloc : à chaque fois que l’athlète le fait, il passe à la séance suivante du bloc. Laisse Séries, Reps… vides : ils viennent du bloc. Un même bloc peut servir dans plusieurs séances.", "Squat 4 séances"),
    ("Superset", "Non", "Même lettre pour les exercices enchaînés qui se suivent.", "A1 / A2"),
    ("Type de série", "Non", "Série (par défaut), Échauffement, Montée en gamme, Top set ou Back-off. Échauffement et montée en gamme se placent avant les séries de travail.", "Montée en gamme"),
    ("Séries", "Oui", "Nombre de séries de la ligne (20 au plus par exercice). En cardio : nombre d’intervalles (1 si vide).", "3"),
    ("Reps", "Oui (sauf cardio)", "Répétitions ou fourchette. Vide en cardio : les objectifs vont dans Temps, Distance, Calories, Watts.", "8, 8-10"),
    ("Charge (kg)", "Non", "Charge cible. Vide en bodybuilding : l’app préremplit la charge et les reps de la dernière fois.", "82,5"),
    ("% 1RM", "Non", "Charge en % du 1RM de l’athlète (calculée par l’app).", "75"),
    ("RPE", "Non", "De 6 à 10 par demi-points. Vide en bodybuilding : RPE 10.", "9"),
    ("Back-off (%)", "Non", "% retiré à la charge de la top set au-dessus. Suffit à faire de la ligne un back-off.", "10"),
    ("% travail", "Non", "Échauffement ou montée en gamme : % de la charge de la série de travail qui suit (sa charge réelle en séance). Suffit à faire de la ligne un échauffement.", "60"),
    ("Tempo", "Non", "Descente, pause en bas, montée (X = explosif), pause en haut.", "3-1-X-0"),
    ("Temps", "Cardio", "Objectif de temps de chaque intervalle : 1:30, 30 s, 20 min. Colonne en texte brut (sinon le tableur en fait une heure).", "1:30, 30 s"),
    ("Distance (m)", "Cardio", "Distance de chaque intervalle, en mètres.", "500"),
    ("Calories", "Cardio", "Calories de chaque intervalle (affichées par l’ergomètre).", "20"),
    ("Watts", "Cardio", "Puissance moyenne à tenir, avec un temps, une distance ou des calories. Au moins un objectif cardio par ligne, combinables : 500 m en 1:45, 30 s à 300 W.", "250"),
    ("Repos (s)", "Non", "Repos après chaque série, en secondes (90 par défaut, 180 en force). Aussi 1:30 ou 2 min.", "120"),
    ("Consignes", "Non", "Consignes visibles par l’athlète pendant la séance.", "Dos plat"),
    ("Groupe musculaire", "Si nouvel exercice", "Pour un exercice absent de la bibliothèque : il est créé à l’import avec ce groupe.", "Abducteurs"),
    ("", "", "", ""),
    ("BLOC FORCE", "", "Des blocs Force réutilisables : un exercice et son protocole séance par séance. Chaque bloc est créé dans la bibliothèque Blocs Force de l’app (réutilisable pour d’autres athlètes). Dans les séances fixes, la colonne Bloc Force relie un exercice à son bloc.", ""),
    ("Bloc", "Oui (1re ligne)", "Nom du bloc. Vide : reprend celui du dessus. Les lignes d’un bloc se suivent.", "Squat 4 séances"),
    ("Exercice", "Oui (1re ligne)", "L’exercice du bloc (un seul par bloc).", "Squat barre"),
    ("Boucle", "Non", "Oui : après la dernière séance, le bloc repart de la séance 1 (les charges en % suivent le nouveau 1RM s’il a été validé). Non (par défaut) : la dernière séance se répète.", "Oui"),
    ("Repos (s)", "Non", "Repos entre les séries du bloc (180 par défaut).", "240"),
    ("N° séance", "Oui", "Numéro de la séance dans le bloc (1 à 60), dans l’ordre : 1, 2, 3… Vide : reprend celui du dessus. Le bloc compte une séance à chaque fois que l’athlète fait l’exercice.", "1, 2, 3"),
    ("Test 1RM", "Non", "Oui sur la séance de test : l’athlète y valide sa meilleure barre réussie, qui devient son 1RM testé.", "Oui"),
    ("Séries… Tempo", "", "Comme dans les séances fixes : chaque ligne détaille une ou plusieurs séries.", ""),
    ("Consignes", "Non", "Consignes de cette séance du bloc.", "Séance lourde"),
    ("", "", "", ""),
    ("Importer", "", "Dans Praug, espace coach : Programmes > Importer depuis un tableur. Colle le lien du Google Sheets (partagé « Tous les utilisateurs disposant du lien », en lecture) ou dépose le fichier .xlsx. Tous les onglets sont lus. L’app affiche un aperçu et les erreurs ligne par ligne avant de créer le programme.", ""),
    ("Formules", "", "Les formules sont permises (par exemple une charge = séance précédente + 2,5) : l’app lit le résultat affiché.", ""),
    ("Tes exercices", "", "L’onglet Listes contient les exercices fournis au départ. Dans l’app, « Copier ma bibliothèque » donne ta liste à jour, à coller dans la colonne A de Listes.", ""),
]

DARK = PatternFill("solid", fgColor="1F2A24")
LIGHT = PatternFill("solid", fgColor="EEF3EF")
WHITE_BOLD = Font(bold=True, color="FFFFFF")
THIN = Side(style="thin", color="D5DDD7")


def table(ws, columns, data, first_col):
    ws.append([name for name, _ in columns])
    for i, (name, width) in enumerate(columns, start=1):
        cell = ws.cell(row=1, column=i)
        cell.font = WHITE_BOLD
        cell.fill = DARK
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.row_dimensions[1].height = 30
    for values in data:
        ws.append([v if v != "" else None for v in values])
    for i, (name, _) in enumerate(columns, start=1):
        if name in TEXT_COLUMNS:
            for rr in range(2, LAST + 1):
                cell = ws.cell(row=rr, column=i)
                cell.number_format = "@"
                if isinstance(cell.value, (int, float)):
                    cell.value = str(cell.value)
    # Repère visuel : chaque nouvelle séance (ou n° de séance) commence par une ligne teintée
    names = [name for name, _ in columns]
    mark = names.index(first_col) + 1
    for rr in range(2, len(data) + 2):
        if ws.cell(row=rr, column=mark).value:
            for c in range(1, len(columns) + 1):
                ws.cell(row=rr, column=c).border = Border(top=THIN)
                ws.cell(row=rr, column=c).fill = LIGHT


def validation(ws, columns, column_name, source, strict, error=None):
    dv = DataValidation(type="list", formula1=source, allow_blank=True, showErrorMessage=True,
                        errorStyle="stop" if strict else "warning", errorTitle="Valeur inconnue",
                        error=error or ("Choisis une valeur de la liste (onglet Listes)." if strict
                        else "Cet exercice n’est pas dans l’onglet Listes. Renseigne son groupe musculaire pour le créer à l’import."))
    col = get_column_letter([name for name, _ in columns].index(column_name) + 1)
    dv.add(f"{col}2:{col}{LAST}")
    ws.add_data_validation(dv)


LAST = 500


def build():
    wb = Workbook()
    fixed = wb.active
    fixed.title = "Séances fixes"
    table(fixed, FIXED, FIXED_EXAMPLE, "Séance")
    fixed.freeze_panes = "C2"
    force = wb.create_sheet("Bloc Force")
    table(force, FORCE, FORCE_EXAMPLE, "N° séance")
    force.freeze_panes = "C2"

    lists = wb.create_sheet("Listes")
    cols = [("Exercices", EXERCISES), ("Groupes musculaires", MUSCLES), ("Types de série", SET_TYPES),
            ("Spécialités", SPECIALTIES)]
    for j, (title, values) in enumerate(cols, start=1):
        head = lists.cell(row=1, column=j, value=title)
        head.font = WHITE_BOLD
        head.fill = DARK
        lists.column_dimensions[get_column_letter(j)].width = 34 if j == 1 else 22
        for i, v in enumerate(values, start=2):
            lists.cell(row=i, column=j, value=v)
    lists.freeze_panes = "A2"

    for ws, columns in ((fixed, FIXED), (force, FORCE)):
        validation(ws, columns, "Exercice", "Listes!$A$2:$A$400", strict=False)
        validation(ws, columns, "Type de série", f"Listes!$C$2:$C${len(SET_TYPES) + 1}", strict=True)
    validation(fixed, FIXED, "Groupe musculaire", f"Listes!$B$2:$B${len(MUSCLES) + 1}", strict=True)
    validation(fixed, FIXED, "Spécialité", f"Listes!$D$2:$D${len(SPECIALTIES) + 1}", strict=True)
    for name in ("Boucle", "Test 1RM"):
        validation(force, FORCE, name, '"Oui,Non"', strict=True)
    validation(fixed, FIXED, "Bloc Force", "'Bloc Force'!$A$2:$A$500", strict=True,
               error="Choisis un bloc écrit dans la colonne Bloc de l’onglet Bloc Force.")

    help_ws = wb.create_sheet("Aide", 2)
    for values in HELP:
        help_ws.append(values)
    for j, width in enumerate([20, 18, 90, 24], start=1):
        help_ws.column_dimensions[get_column_letter(j)].width = width
        head = help_ws.cell(row=1, column=j)
        head.font = WHITE_BOLD
        head.fill = DARK
    for r in help_ws.iter_rows(min_row=2):
        r[0].font = Font(bold=True)
        for cell in r:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
        if r[0].value in ("SÉANCES FIXES", "BLOC FORCE"):
            for cell in r:
                cell.fill = LIGHT
    help_ws.freeze_panes = "A2"

    OUT.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUT)
    print(f"{OUT.relative_to(ROOT)} : {len(FIXED_EXAMPLE)} lignes de séances fixes, {len(FORCE_EXAMPLE)} lignes de bloc Force, {len(EXERCISES)} exercices")


if __name__ == "__main__":
    build()
