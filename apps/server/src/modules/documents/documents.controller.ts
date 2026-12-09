import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { AuthGuard } from "../identity/auth.guard";
import { AuthUser } from "../identity/auth.types";
import { CurrentUser } from "../identity/current-user.decorator";
import { DocumentsService } from "./documents.service";
import { CreateDocumentDto } from "./dto/create-document.dto";
import {
  DocumentActionNoteDto,
  RejectDocumentDto,
} from "./dto/document-action.dto";
import { ListDocumentsDto } from "./dto/list-documents.dto";
import { UpdateDocumentDto } from "./dto/update-document.dto";

@ApiTags("documents")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("documents")
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get("organizations/:organizationId")
  @ApiOperation({ summary: "List documents sent or received by an organization" })
  list(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query() query: ListDocumentsDto,
  ) {
    return this.documents.list(user.id, organizationId, query);
  }

  @Post("organizations/:organizationId")
  @ApiOperation({ summary: "Create a draft business document" })
  @ApiHeader({
    name: "Idempotency-Key",
    required: false,
    description: "Optional key to prevent duplicate document creation on retry",
  })
  create(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: CreateDocumentDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.documents.create(user.id, organizationId, input, idempotencyKey);
  }

  @Get("organizations/:organizationId/:documentId")
  @ApiOperation({ summary: "Get a document with line items and event history" })
  get(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("documentId", ParseUUIDPipe) documentId: string,
  ) {
    return this.documents.get(user.id, organizationId, documentId);
  }

  @Patch("organizations/:organizationId/:documentId")
  @ApiOperation({ summary: "Update a draft document before sending" })
  updateDraft(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("documentId", ParseUUIDPipe) documentId: string,
    @Body() input: UpdateDocumentDto,
  ) {
    return this.documents.updateDraft(
      user.id,
      organizationId,
      documentId,
      input,
    );
  }

  @Post("organizations/:organizationId/:documentId/send")
  @ApiOperation({
    summary: "Send and deliver a draft document over an accepted connection",
  })
  @ApiHeader({ name: "Idempotency-Key", required: false })
  send(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("documentId", ParseUUIDPipe) documentId: string,
    @Body() input: DocumentActionNoteDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.documents.send(
      user.id,
      organizationId,
      documentId,
      input.note,
      idempotencyKey,
    );
  }

  @Post("organizations/:organizationId/:documentId/acknowledge")
  @ApiOperation({ summary: "Acknowledge receipt of a delivered document" })
  @ApiHeader({ name: "Idempotency-Key", required: false })
  acknowledge(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("documentId", ParseUUIDPipe) documentId: string,
    @Body() input: DocumentActionNoteDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.documents.acknowledge(
      user.id,
      organizationId,
      documentId,
      input.note,
      idempotencyKey,
    );
  }

  @Post("organizations/:organizationId/:documentId/reject")
  @ApiOperation({ summary: "Reject a delivered document with a reason" })
  @ApiHeader({ name: "Idempotency-Key", required: false })
  reject(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("documentId", ParseUUIDPipe) documentId: string,
    @Body() input: RejectDocumentDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.documents.reject(
      user.id,
      organizationId,
      documentId,
      input.reason,
      idempotencyKey,
    );
  }

  @Post("organizations/:organizationId/:documentId/cancel")
  @ApiOperation({
    summary: "Cancel a draft or unacknowledged document as the issuer",
  })
  @ApiHeader({ name: "Idempotency-Key", required: false })
  cancel(
    @CurrentUser() user: AuthUser,
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("documentId", ParseUUIDPipe) documentId: string,
    @Body() input: DocumentActionNoteDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.documents.cancel(
      user.id,
      organizationId,
      documentId,
      input.note,
      idempotencyKey,
    );
  }
}
