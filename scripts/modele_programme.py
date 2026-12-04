"""
Génère le modèle de tableur pour importer un programme dans Praug :
public/modele-programme-praug.xlsx (feuilles Programme, Aide et Listes).

    python3 scripts/modele_programme.py

Les colonnes doivent rester alignées sur TEMPLATE_COLUMNS (src/lib/sheetImport.ts).
"""
import re
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "modele-programme-praug.xlsx"

COLUMNS = [
    ("Bloc", 16), ("Objectif", 15), ("Semaine", 9), ("Séance", 16), ("Exercice", 32), ("Superset", 9),
    ("Type de série", 14), ("Séries", 8), ("Reps", 8), ("Charge (kg)", 11), ("RPE", 6), ("Back-off (%)", 12),
    ("Tempo", 9), ("Repos (s)", 9), ("Consignes", 40), ("Spécialité", 13), ("Groupe musculaire", 18),
]
TEXT_COLUMNS = {"Semaine", "Superset", "Reps", "Tempo", "Repos (s)", "Back-off (%)"}

# Exercices fournis au départ (supabase/migrations/..._default_exercises.sql)
seed = (ROOT / "supabase" / "migrations" / "20261121000100_default_exercises.sql").read_text()
EXERCISES = sorted(re.findall(r"^\s*\('([^']+)'", seed, re.M), key=str.casefold)

MUSCLES = ["Pectoraux", "Dos", "Trapèzes", "Lombaires", "Épaules", "Biceps", "Triceps", "Avant-bras",
           "Quadriceps", "Ischio-jambiers", "Fessiers", "Adducteurs", "Abducteurs", "Mollets",
           "Abdominaux", "Obliques", "Cardio", "Corps entier"]
SET_TYPES = ["Série", "Échauffement", "Top set", "Back-off"]
GOALS = ["Hypertrophie", "Force", "Puissance", "Endurance musculaire", "Affûtage", "Décharge",
         "Préparation générale", "Technique", "Autre"]
SPECIALTIES = ["Bodybuilding", "Force", "Cardio"]

H = ["Bloc", "Objectif", "Semaine", "Séance", "Exercice", "Superset", "Type de série", "Séries", "Reps",
     "Charge (kg)", "RPE", "Back-off (%)", "Tempo", "Repos (s)", "Consignes", "Spécialité", "Groupe musculaire"]


def r(**kw):
    keys = {"bloc": "Bloc", "obj": "Objectif", "sem": "Semaine", "seance": "Séance", "ex": "Exercice",
            "ss": "Superset", "type": "Type de série", "series": "Séries", "reps": "Reps", "kg": "Charge (kg)",
            "rpe": "RPE", "bo": "Back-off (%)", "tempo": "Tempo", "repos": "Repos (s)", "note": "Consignes",
            "spe": "Spécialité", "groupe": "Groupe musculaire"}
    row = {keys[k]: v for k, v in kw.items()}
    return [row.get(h, "") for h in H]


def week(n, kg_step, rpe_step):
    """Une semaine du bloc hypertrophie (2 séances)."""
    first = dict(bloc="Hypertrophie", obj="Hypertrophie", sem=str(n)) if n == 1 else dict(sem=str(n))
    return [
        r(**first, seance="Haut du corps", ex="Développé couché barre", type="Échauffement", series=2, reps="8",
          kg=40, repos="180", note="2 séries d’échauffement, une top set puis 3 back-off à -10 %"),
        r(type="Top set", series=1, reps="5", rpe=8 + rpe_step, tempo="3-1-X-0"),
        r(type="Back-off", series=3, reps="8", bo="10", tempo="3-1-X-0"),
        r(ex="Rowing barre", series=4, reps="8-10", rpe=8 + rpe_step, tempo="2-0-1-1", repos="120", note="Dos plat, tirer vers le nombril"),
        r(ex="Développé épaules haltères", ss="A1", series=3, reps="10-12", kg=22 + kg_step, repos="0"),
        r(ex="Élévations latérales", ss="A2", series=3, reps="12-15", rpe=9, repos="90"),
        r(ex="Curl haltères incliné", ss="B1", series=3, reps="10-12", kg=12, repos="0"),
        r(ex="Extension triceps poulie haute", ss="B2", series=3, reps="12-15", rpe=9, repos="75"),
        r(seance="Bas du corps", ex="Squat barre", type="Top set", series=1, reps="4-6", rpe=8 + rpe_step, repos="240"),
        r(type="Back-off", series=3, reps="6", bo="12,5"),
        r(ex="Soulevé de terre jambes tendues", series=3, reps="8-10", kg=80 + kg_step, tempo="3-0-1-0", repos="150"),
        r(ex="Leg curl", series=3, reps="12", rpe=9, repos="90"),
        r(ex="Abduction machine", series=3, reps="15-20", repos="60", note="Exercice créé à l’import (groupe renseigné)", groupe="Abducteurs"),
        r(ex="Rameur", series=1, reps="10", repos="0", note="Retour au calme, 10 minutes", spe="Cardio"),
    ]


EXAMPLE = [
    *week(1, 0, 0),
    *week(2, 2.5, 0.5),
    r(bloc="Décharge", obj="Décharge", sem="1", seance="Full body", ex="Squat barre", series=2, reps="5", rpe=6, repos="180"),
    r(ex="Développé couché barre", series=2, reps="5", rpe=6, repos="180"),
    r(ex="Tractions", series=2, reps="6-8", rpe=7, repos="120"),
    r(ex="Relevé de jambes suspendu", series=2, reps="10", repos="60"),
]

HELP = [
    ("Colonne", "Obligatoire ?", "Ce qu’on y écrit", "Exemples"),
    ("Bloc", "Non", "Nom du bloc (mésocycle). Vide sur toutes les lignes : un cycle de séances qui se répète, sans blocs. Une cellule vide reprend le bloc du dessus.", "Hypertrophie, Bloc 1"),
    ("Objectif", "Non", "Objectif du bloc, sur sa première ligne (liste déroulante).", "Force, Décharge"),
    ("Semaine", "Avec un bloc", "Numéro de la semaine dans le bloc (1 à 26). Vide : reprend celle du dessus. La durée du bloc = la plus grande semaine.", "1, 2, 3"),
    ("Séance", "Oui (1re ligne)", "Nom de la séance. Vide : reprend celle du dessus. Les séances d’une même semaine gardent leur ordre d’apparition.", "Push, Jour A, Haut du corps"),
    ("Exercice", "Oui", "Nom exact d’un exercice de la bibliothèque (liste déroulante, onglet Listes). Une ligne SANS exercice ajoute des séries à l’exercice du dessus (échauffement, top set puis back-off…).", "Squat barre"),
    ("Superset", "Non", "Même lettre pour les exercices enchaînés qui se suivent.", "A1 / A2, ou A / A"),
    ("Type de série", "Non", "Série (par défaut), Échauffement, Top set ou Back-off. Plusieurs lignes pour un même exercice = séries réglées une par une.", "Top set"),
    ("Séries", "Oui", "Nombre de séries de la ligne (1 à 20 ; 20 au plus par exercice).", "3"),
    ("Reps", "Oui", "Répétitions ou fourchette. En cardio : durée en minutes. Colonne au format Texte pour que 8-10 ne devienne pas une date.", "8, 8-10, 6 à 8"),
    ("Charge (kg)", "Non", "Charge cible en kg. Vide : charge calculée au RPE depuis le 1RM de l’athlète, ou libre.", "82,5"),
    ("RPE", "Non", "RPE cible, de 6 à 10 par demi-points.", "8, 7,5"),
    ("Back-off (%)", "Non", "Pour une série Back-off : % retiré à la charge de la top set au-dessus. Remplir cette colonne suffit à faire de la ligne un back-off.", "10, 12,5"),
    ("Tempo", "Non", "4 temps : descente, pause en bas, montée (X = explosif), pause en haut.", "3-1-X-0"),
    ("Repos (s)", "Non", "Repos après chaque série, en secondes (90 par défaut). Aussi 1:30 ou 2 min.", "90, 1:30"),
    ("Consignes", "Non", "Consignes visibles par l’athlète pendant la séance.", "Dos plat"),
    ("Spécialité", "Non", "Bodybuilding (par défaut), Force ou Cardio. En cardio, Reps = minutes.", "Cardio"),
    ("Groupe musculaire", "Si nouvel exercice", "Seulement pour un exercice absent de la bibliothèque : il sera créé à l’import avec ce groupe.", "Abducteurs"),
    ("", "", "", ""),
    ("Importer", "", "Dans Praug, espace coach : Programmes > Importer depuis un tableur. Colle le lien du Google Sheets (partagé « Tous les utilisateurs disposant du lien », en lecture) ou dépose le fichier .xlsx / .csv. L’app affiche un aperçu et les erreurs ligne par ligne avant de créer le programme.", ""),
    ("Onglet lu", "", "Le lien Google Sheets lit l’onglet ouvert au moment où tu copies le lien : copie-le depuis l’onglet Programme. Un fichier .xlsx : l’onglet nommé Programme.", ""),
    ("Tes exercices", "", "L’onglet Listes contient les exercices fournis au départ. Dans l’app, le bouton « Copier ma bibliothèque » donne la liste à jour : colle-la dans la colonne A de Listes.", ""),
]

DARK = PatternFill("solid", fgColor="1F2A24")
LIGHT = PatternFill("solid", fgColor="EEF3EF")
WHITE_BOLD = Font(bold=True, color="FFFFFF")
THIN = Side(style="thin", color="D5DDD7")


def build():
    wb = Workbook()
    ws = wb.active
    ws.title = "Programme"
    ws.append([c for c, _ in COLUMNS])
    for i, (name, width) in enumerate(COLUMNS, start=1):
        cell = ws.cell(row=1, column=i)
        cell.font = WHITE_BOLD
        cell.fill = DARK
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.row_dimensions[1].height = 30
    ws.freeze_panes = "F2"

    for row in EXAMPLE:
        ws.append([v if v != "" else None for v in row])
    last = 500
    for i, (name, _) in enumerate(COLUMNS, start=1):
        if name in TEXT_COLUMNS:
            for rr in range(2, last + 1):
                cell = ws.cell(row=rr, column=i)
                cell.number_format = "@"
                if isinstance(cell.value, (int, float)):
                    cell.value = str(cell.value)
    # Repère visuel : chaque nouvelle séance est soulignée
    seance_col = H.index("Séance") + 1
    for rr in range(2, len(EXAMPLE) + 2):
        if ws.cell(row=rr, column=seance_col).value:
            for c in range(1, len(COLUMNS) + 1):
                ws.cell(row=rr, column=c).border = Border(top=THIN)
                ws.cell(row=rr, column=c).fill = LIGHT

    # Feuille Listes
    lists = wb.create_sheet("Listes")
    cols = [("Exercices", EXERCISES), ("Groupes musculaires", MUSCLES), ("Types de série", SET_TYPES),
            ("Objectifs de bloc", GOALS), ("Spécialités", SPECIALTIES)]
    for j, (title, values) in enumerate(cols, start=1):
        head = lists.cell(row=1, column=j, value=title)
        head.font = WHITE_BOLD
        head.fill = DARK
        lists.column_dimensions[get_column_letter(j)].width = 34 if j == 1 else 22
        for i, v in enumerate(values, start=2):
            lists.cell(row=i, column=j, value=v)
    lists.freeze_panes = "A2"

    def validation(column_name, source, strict):
        dv = DataValidation(type="list", formula1=source, allow_blank=True, showErrorMessage=True,
                            errorStyle="stop" if strict else "warning",
                            errorTitle="Valeur inconnue",
                            error="Choisis une valeur de la liste (onglet Listes)." if strict
                            else "Cet exercice n’est pas dans l’onglet Listes. Renseigne son groupe musculaire pour le créer à l’import.")
        col = get_column_letter(H.index(column_name) + 1)
        dv.add(f"{col}2:{col}{last}")
        ws.add_data_validation(dv)

    validation("Exercice", "Listes!$A$2:$A$400", strict=False)
    validation("Groupe musculaire", f"Listes!$B$2:$B${len(MUSCLES) + 1}", strict=True)
    validation("Type de série", f"Listes!$C$2:$C${len(SET_TYPES) + 1}", strict=True)
    validation("Objectif", f"Listes!$D$2:$D${len(GOALS) + 1}", strict=True)
    validation("Spécialité", f"Listes!$E$2:$E${len(SPECIALTIES) + 1}", strict=True)

    # Feuille Aide
    help_ws = wb.create_sheet("Aide", 1)
    for row in HELP:
        help_ws.append(row)
    for j, width in enumerate([18, 18, 90, 28], start=1):
        help_ws.column_dimensions[get_column_letter(j)].width = width
        head = help_ws.cell(row=1, column=j)
        head.font = WHITE_BOLD
        head.fill = DARK
    for row in help_ws.iter_rows(min_row=2):
        row[0].font = Font(bold=True)
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    help_ws.freeze_panes = "A2"

    OUT.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUT)
    print(f"{OUT.relative_to(ROOT)} : {len(EXAMPLE)} lignes d’exemple, {len(EXERCISES)} exercices")


if __name__ == "__main__":
    build()
