/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 技能控制器：分页/详情/创建/更新/删除、员工装载分配、生成器起草
 */
import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator'

import { AiSkillService } from './ai-skill.service'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { PageParamDto } from '../../../common/dto/page.dto'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { AI_SKILL_TOOLS_MAX } from '../ai.constants'
import { AI_PERMISSION_CODES } from '../permissions'

class SkillPageDto extends PageParamDto {
  @IsOptional()
  @IsString()
  keyword?: string
}

class SkillToolsDto {
  @IsOptional()
  @IsArray({ message: '随挂工具必须为数组' })
  @ArrayMaxSize(AI_SKILL_TOOLS_MAX, { message: `单技能随挂工具上限 ${AI_SKILL_TOOLS_MAX} 个` })
  @IsString({ each: true, message: '随挂工具必须为字符串数组' })
  tools?: string[]
}

class SkillCreateDto extends SkillToolsDto {
  @IsString()
  @IsNotEmpty({ message: '技能名不能为空' })
  @MaxLength(60)
  name: string

  @IsString()
  @IsNotEmpty({ message: '标题不能为空' })
  @MaxLength(80)
  title: string

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string

  @IsString()
  @IsNotEmpty({ message: '技能说明书不能为空' })
  @MinLength(20, { message: '技能说明书过短（至少 20 字）' })
  instructions: string

  @IsOptional()
  @IsString()
  source?: string
}

class SkillUpdateDto extends SkillToolsDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  title?: string

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string

  @IsOptional()
  @IsString()
  @MinLength(20, { message: '技能说明书过短（至少 20 字）' })
  instructions?: string

  @IsOptional()
  @IsBoolean()
  status?: boolean
}

class SkillAssignDto {
  @IsOptional()
  @IsBoolean()
  append?: boolean

  @IsUUID('all', { message: '员工 ID 格式不正确' })
  workerId: string

  @IsArray({ message: '技能清单必须为数组' })
  @ArrayMinSize(0)
  @ArrayMaxSize(8, { message: '单员工技能上限 8 个' })
  @IsUUID('all', { each: true, message: '技能 ID 格式不正确' })
  skillIds: string[]
}

class SkillGenerateDto {
  @IsString()
  @IsNotEmpty({ message: '需求描述不能为空' })
  @MinLength(5, { message: '需求描述至少 5 个字符' })
  @MaxLength(1000)
  requirement: string
}

@ApiTags('AI员工-技能')
@Controller('ai/skills')
export class AiSkillController {
  constructor(private readonly skillService: AiSkillService) {}

  @ApiOperation({ summary: '技能分页' })
  @RequirePermissions(AI_PERMISSION_CODES.CHAT_QUERY)
  @Get()
  async getPage(@Query() dto: SkillPageDto): Promise<PageResult<unknown>> {
    return this.skillService.getPage(dto)
  }

  @ApiOperation({ summary: '随挂工具目录（技能编辑器选项与白名单数据源）' })
  @RequirePermissions(AI_PERMISSION_CODES.SKILL_MANAGE)
  @Get('tool-catalog')
  getToolCatalog(): unknown {
    return this.skillService.getToolCatalog()
  }

  @ApiOperation({ summary: '重设或追加员工技能装载' })
  @OperateLog('AI员工', '技能装载')
  @RequirePermissions(AI_PERMISSION_CODES.SKILL_MANAGE)
  @Put('assign')
  async assign(@Body() dto: SkillAssignDto): Promise<void> {
    await this.skillService.assign(dto.workerId, dto.skillIds, dto.append)
  }

  @ApiOperation({ summary: '技能详情（附装载员工数）' })
  @RequirePermissions(AI_PERMISSION_CODES.CHAT_QUERY)
  @Get(':id')
  async getDetail(@Param('id') id: string): Promise<{ skill: unknown, workerCount: number }> {
    return this.skillService.getDetail(id)
  }

  @ApiOperation({ summary: '创建技能（人工确认后落库）' })
  @OperateLog('AI员工', '创建技能')
  @RequirePermissions(AI_PERMISSION_CODES.SKILL_MANAGE)
  @Post()
  async create(@Body() dto: SkillCreateDto, @CurrentUser() user: AuthUser): Promise<string> {
    return this.skillService.create(dto, user.id)
  }

  @ApiOperation({ summary: '技能生成器（LLM 起草，返回草稿不落库）' })
  @RequirePermissions(AI_PERMISSION_CODES.SKILL_MANAGE)
  @Post('generate')
  async generate(@Body() dto: SkillGenerateDto): Promise<unknown> {
    return this.skillService.generate(dto.requirement)
  }

  @ApiOperation({ summary: '更新技能（已分配时版本递增）' })
  @OperateLog('AI员工', '更新技能')
  @RequirePermissions(AI_PERMISSION_CODES.SKILL_MANAGE)
  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: SkillUpdateDto): Promise<void> {
    await this.skillService.update(id, dto)
  }

  @ApiOperation({ summary: '删除技能' })
  @OperateLog('AI员工', '删除技能')
  @RequirePermissions(AI_PERMISSION_CODES.SKILL_MANAGE)
  @Delete(':id')
  async remove(@Param('id') id: string): Promise<void> {
    await this.skillService.remove(id)
  }
}
