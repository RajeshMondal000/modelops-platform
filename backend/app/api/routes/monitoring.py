from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
)

from sqlalchemy.orm import Session

from app.auth.dependencies import require_runtime_auth
from app.db.session import get_db

from app.services.drift_service import (
    MonitoringConflictError,
    MonitoringNotFoundError,
    MonitoringUnavailableError,
    create_drift_analysis,
    create_reference_baseline_for_version,
    get_monitoring_report,
    list_monitoring_reports,
    delete_monitoring_report,
    delete_monitoring_reports_for_version,
)


router = APIRouter()


@router.post(
    "/models/{model_name}/versions/{version}/baseline",
)
def create_baseline(
    model_name: str,
    version: int,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        return create_reference_baseline_for_version(
            db=db,
            model_name=model_name,
            version=version,
        )

    except MonitoringNotFoundError as exc:

        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except MonitoringConflictError as exc:

        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except ValueError as exc:

        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except MonitoringUnavailableError as exc:

        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc


@router.post(
    "/models/{model_name}/versions/{version}/drift",
)
def run_drift_analysis(
    model_name: str,
    version: int,
    lookback_days: int = Query(
        default=7,
        ge=1,
        le=90,
    ),
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        return create_drift_analysis(
            db=db,
            model_name=model_name,
            version=version,
            lookback_days=lookback_days,
        )

    except MonitoringNotFoundError as exc:

        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except MonitoringConflictError as exc:

        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except ValueError as exc:

        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except MonitoringUnavailableError as exc:

        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc


@router.get(
    "/models/{model_name}/versions/{version}/reports",
)
def get_monitoring_reports(
    model_name: str,
    version: int,
    limit: int = Query(
        default=20,
        ge=1,
        le=100,
    ),
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    return list_monitoring_reports(
        db=db,
        model_name=model_name,
        version=version,
        limit=limit,
    )


@router.get("/reports/{report_id}")
def get_monitoring_report_details(
    report_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        return get_monitoring_report(
            db=db,
            report_id=report_id,
        )

    except MonitoringNotFoundError as exc:

        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc


@router.delete("/reports/{report_id}")
def delete_report(
    report_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        return delete_monitoring_report(
            db=db,
            report_id=report_id,
        )

    except MonitoringNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc


@router.delete(
    "/models/{model_name}/versions/{version}/reports",
)
def clear_version_monitoring_history(
    model_name: str,
    version: int,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    return delete_monitoring_reports_for_version(
        db=db,
        model_name=model_name,
        version=version,
    )