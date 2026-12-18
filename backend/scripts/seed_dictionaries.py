import asyncio

from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import (
    Company,
    Department,
    Employee,
    Location,
    LocationDepartment,
    TaskCategory,
)

COMPANIES = [
    ("FS", "Pangasinan Five Star Bus Co."),
    ("LCTI", "Luzon Cisco Transit Inc."),
    ("BTCI", "Bataan Transit Co., Inc."),
    ("FNLT", "First North Luzon Transit"),
    ("MDL", "Maria De Leon"),
    ("CBM", "Cubao Motors"),
    ("ATTI", "Asian Transport and Tourism Institute Inc."),
    ("LNDRY", "Laundry Group"),
    ("FSC", "Food Stop Company"),
    ("HG", "Hotel Group"),
    ("AH", "Adamo Holdings"),
    ("RG", "Resort Group"),
    ("PMO", "Property Management Office"),
]

LOCATIONS = [
    ("TBD", "Unassigned / Pending Review"),
    ("AVN", "Avenida"),
    ("BTM", "Bataan Mirasol"),
    ("CAL", "Caloocan"),
    ("FSM", "Five Star Mirasol"),
    ("PSY", "Pasay"),
    ("CMA", "Cubao Maya"),
    ("MEY", "Meycauayan"),
    ("MTL", "Montreal"),
    ("SNC", "San Carlos"),
    ("SSH", "Sunshine"),
    ("CLS", "Calasiao"),
    ("CSM", "Cisco Mirasol"),
    ("VAL", "Valenzuela"),
    ("NWT", "Northway Terminal"),
    ("TRL", "Tarlac"),
]

DEPARTMENTS = [
    ("ACCT", "Accounting"),
    ("HR", "Human Resources"),
    ("OPS", "Operation"),
    ("OPRES", "Office of the President"),
    ("MAINT", "Maintenance"),
    ("CASH", "Cash Management"),
    ("SOG", "SOG"),
    ("SOG-DIG", "SOG - Digital"),
    ("ATTI", "ATTI"),
    ("SEC", "Security"),
    ("HERO", "Hero Pharma"),
    ("BP", "Business Process"),
    ("BP-FUEL", "Business Process - Fuel Team"),
    ("BP-GPS", "Business Process - GPS Team"),
    ("PURCH", "Purchasing"),
    ("CS", "Customer Service"),
    ("FIN", "Finance"),
    ("ADMIN", "Admin"),
    ("AP", "AP Team"),
    ("N/A", "N/A"),
]

TASKS = [
    ("NET-CFG", "Network Configuration", "High"),
    ("PC-ASSESS", "PC/Laptop Assessment", "Low"),
    ("SRV-ASSESS", "Server Assessment", "High"),
    ("PRN-TS", "Printer Troubleshoot", "High"),
    ("SW-ASST", "Software Assistance", "Medium"),
    ("PRN-NET", "Printer Network Connection", "Medium"),
    ("PC-HW-REP", "PC/Laptop Hardware Replacement", "High"),
    ("PERIPH-REP", "Peripherals Replacement", "Low"),
    ("PC-TS", "PC/Laptop Troubleshoot", "Medium"),
    ("PC-PMS", "PC/Laptop PMS", "Low"),
    ("PC-SETUP", "PC/Laptop Set-up", "Medium"),
    ("PRN-PMS", "Printer PMS", "Low"),
    ("PRN-SETUP", "Printer Set-up", "Medium"),
    ("TAB-SETUP", "Tablet Set-up", "Low"),
    ("NA", "N/A", None),
]

SUBTASKS = [
    ("NET-CFG-OUT", "Network Outage / Down Link", "NET-CFG", "High"),
    ("NET-CFG-WIFI", "Wi-Fi / Access Point Issue", "NET-CFG", None),
    ("SRV-ASSESS-DOWN", "Critical Server Unreachable", "SRV-ASSESS", None),
    ("SRV-ASSESS-BACKUP", "Backup & Storage Check", "SRV-ASSESS", "High"),
    ("PRN-TS-JAM", "Paper Jam / Roller Issue", "PRN-TS", "Medium"),
    ("PRN-TS-POS", "Booth / POS Receipt Printer Down", "PRN-TS", "High"),
    ("PC-TS-BOOT", "OS / Boot Failure", "PC-TS", "High"),
    ("PC-TS-PERF", "Slow Performance / Hang", "PC-TS", None),
    ("SW-ASST-ACC", "Line-of-Business App Access / Error", "SW-ASST", "High"),
    ("SW-ASST-OFF", "Office / Productivity App Help", "SW-ASST", "Low"),
]


async def seed(demo=False):
    from sqlalchemy.dialects.postgresql import insert

    async with AsyncSessionLocal() as session:
        async with session.begin():
            for model, values in (
                (Company, COMPANIES),
                (Location, LOCATIONS),
                (Department, DEPARTMENTS),
            ):
                for code, name in values:
                    statement = (
                        insert(model)
                        .values(code=code, name=name)
                        .on_conflict_do_nothing(index_elements=[model.code])
                    )
                    await session.execute(statement)

            for code, name, default_risk in TASKS:
                await session.execute(
                    insert(TaskCategory)
                    .values(
                        code=code,
                        name=name,
                        parent_code=None,
                        default_risk=default_risk,
                        is_active=True,
                    )
                    .on_conflict_do_nothing(index_elements=[TaskCategory.code])
                )

            for code, name, parent_code, default_risk in SUBTASKS:
                await session.execute(
                    insert(TaskCategory)
                    .values(
                        code=code,
                        name=name,
                        parent_code=parent_code,
                        default_risk=default_risk,
                        is_active=True,
                    )
                    .on_conflict_do_nothing(index_elements=[TaskCategory.code])
                )

            # Provision TBD location to all departments and N/A department to all locations
            tbd_loc = await session.scalar(
                select(Location).where(Location.code == "TBD")
            )
            if tbd_loc:
                depts = (await session.scalars(select(Department))).all()
                for d in depts:
                    await session.execute(
                        insert(LocationDepartment)
                        .values(
                            location_id=tbd_loc.id, department_id=d.id, is_active=True
                        )
                        .on_conflict_do_nothing()
                    )

            na_dept = await session.scalar(
                select(Department).where(Department.code == "N/A")
            )
            if na_dept:
                all_locs = (await session.scalars(select(Location))).all()
                for loc in all_locs:
                    await session.execute(
                        insert(LocationDepartment)
                        .values(
                            location_id=loc.id,
                            department_id=na_dept.id,
                            is_active=True,
                        )
                        .on_conflict_do_nothing()
                    )

            # Do not invent production department mappings or employees.
            if demo:
                from app.core.config import settings

                if settings.ENVIRONMENT == "production":
                    raise ValueError("Demo seeding is prohibited in production")
                company = await session.scalar(
                    select(Company).where(Company.code == "FS")
                )
                location = await session.scalar(
                    select(Location).where(Location.code == "PSY")
                )
                department = await session.scalar(
                    select(Department).where(Department.code == "CASH")
                )
                await session.execute(
                    insert(LocationDepartment)
                    .values(location_id=location.id, department_id=department.id)
                    .on_conflict_do_nothing()
                )
                await session.execute(
                    insert(Employee)
                    .values(
                        employee_id="1042",
                        full_name="Santos, Maria",
                        email="maria.santos@example.com",
                        company_id=company.id,
                        location_id=location.id,
                        department_id=department.id,
                    )
                    .on_conflict_do_nothing(index_elements=[Employee.employee_id])
                )
    print("Dictionary seeding complete.")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--demo", action="store_true")
    asyncio.run(seed(parser.parse_args().demo))
