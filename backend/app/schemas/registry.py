from pydantic import BaseModel, Field, field_validator


class RegisterModelRequest(BaseModel):

    training_run_id: str = Field(
        min_length=36,
        max_length=36,
    )

    name: str = Field(
        min_length=1,
        max_length=128,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]*$",
    )

    description: str | None = Field(
        default=None,
        max_length=2000,
    )


class SetModelAliasRequest(BaseModel):

    version: int = Field(
        ge=1,
    )

    alias: str = Field(
        min_length=1,
        max_length=64,
        pattern=r"^[A-Za-z][A-Za-z0-9_-]{0,63}$",
    )

    @field_validator("alias")
    @classmethod
    def reject_version_style_alias(cls, value: str) -> str:

        if value.startswith("v") and value[1:].isdigit():
            raise ValueError(
                "Alias names cannot use reserved version-style "
                "names such as v1 or v2."
            )

        return value