import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentWorkspace } from '../../common/decorators/current.decorators';
import { WorkspaceRoles } from '../../common/decorators/workspace-roles.decorator';
import { WorkspaceGuard } from '../../common/guards/workspace.guard';
import { WorkspaceRolesGuard } from '../../common/guards/workspace-roles.guard';
import type { WorkspaceContext } from '../../common/types/request.types';
import {
  ApplicationQueryDto,
  CreateApplicationDto,
  CreateApplicationStoreDto,
  CreateStoreAppDto,
  StoreAppListQueryDto,
  StoreAppQueryDto,
  UpdateApplicationDto,
  UpdateApplicationStoreDto,
  UpdateStoreAppDto,
} from './applications.dto';
import { ApplicationsService } from './applications.service';

@Controller()
@UseGuards(WorkspaceGuard, WorkspaceRolesGuard)
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @Get('applications')
  async list(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Query() query: ApplicationQueryDto,
  ) {
    return this.applications.list(workspace.id, query);
  }

  @Post('applications')
  @WorkspaceRoles('owner', 'admin')
  async create(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Body() dto: CreateApplicationDto,
  ) {
    return this.applications.create(workspace.id, dto);
  }

  @Get('applications/:id')
  async detail(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
  ) {
    return this.applications.detail(workspace.id, id);
  }

  @Patch('applications/:id')
  @WorkspaceRoles('owner', 'admin')
  async update(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: UpdateApplicationDto,
  ) {
    return this.applications.update(workspace.id, id, dto);
  }

  @Delete('applications/:id/permanent')
  @WorkspaceRoles('owner', 'admin')
  @HttpCode(204)
  async purge(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
  ) {
    await this.applications.purge(workspace.id, id);
  }

  @Delete('applications/:id')
  @WorkspaceRoles('owner', 'admin')
  @HttpCode(204)
  async archive(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
  ) {
    await this.applications.archive(workspace.id, id);
  }

  @Get('applications/:id/stores')
  async listStores(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
  ) {
    return this.applications.listApplicationStores(workspace.id, id);
  }

  @Post('applications/:id/stores')
  @WorkspaceRoles('owner', 'admin')
  async addStore(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: CreateApplicationStoreDto,
  ) {
    return this.applications.addApplicationStore(workspace.id, id, dto);
  }

  @Patch('application-stores/:id')
  @WorkspaceRoles('owner', 'admin')
  async updateStore(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: UpdateApplicationStoreDto,
  ) {
    return this.applications.updateApplicationStore(workspace.id, id, dto);
  }

  @Delete('application-stores/:id')
  @WorkspaceRoles('owner', 'admin')
  @HttpCode(204)
  async removeStore(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
  ) {
    await this.applications.removeApplicationStore(workspace.id, id);
  }

  @Get('applications/:id/store-apps')
  async listStoreApps(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
    @Query() query: StoreAppQueryDto,
  ) {
    return this.applications.listStoreApps(workspace.id, id, query);
  }

  @Get('store-apps')
  async listAllStoreApps(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Query() query: StoreAppListQueryDto,
  ) {
    return this.applications.listAllStoreApps(workspace.id, query);
  }

  @Post('store-apps/:id/sync')
  @WorkspaceRoles('owner', 'admin')
  async triggerSync(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
  ) {
    return this.applications.triggerSync(workspace.id, id);
  }

  @Post('applications/:id/store-apps')
  @WorkspaceRoles('owner', 'admin')
  async addStoreApp(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: CreateStoreAppDto,
  ) {
    return this.applications.addStoreApp(workspace.id, id, dto);
  }

  @Patch('store-apps/:id')
  @WorkspaceRoles('owner', 'admin')
  async updateStoreApp(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: UpdateStoreAppDto,
  ) {
    return this.applications.updateStoreApp(workspace.id, id, dto);
  }

  @Delete('store-apps/:id')
  @WorkspaceRoles('owner', 'admin')
  @HttpCode(204)
  async removeStoreApp(
    @CurrentWorkspace() workspace: WorkspaceContext,
    @Param('id') id: string,
  ) {
    await this.applications.removeStoreApp(workspace.id, id);
  }
}
