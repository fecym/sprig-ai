import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { DemoNoteService } from './demo-note.service';
import { Public } from '../auth/public.decorator';
import {
  createDemoNoteSchema,
  demoNoteParamsSchema,
  listDemoNotesQuerySchema,
  updateDemoNoteSchema,
  type CreateDemoNoteInput,
  type DemoNoteParams,
  type ListDemoNotesQuery,
  type UpdateDemoNoteInput,
} from './demo-note.schema';

/** Swagger 中复用的示例记录响应结构。 */
const demoNoteExample = {
  id: '7f78b4f8-ee33-4aa9-9be9-403346182e5a',
  title: '第一条示例记录',
  content: '这是用于学习 NestJS 分层开发的示例内容',
  isPublished: false,
  createdAt: '2026-12-27T12:00:00.000Z',
  updatedAt: '2026-12-27T12:00:00.000Z',
};

/** Swagger 中复用的统一成功响应包装。 */
function successExample(data: unknown) {
  return {
    schema: {
      example: {
        code: 0,
        message: 'success',
        data,
      },
    },
  };
}

/**
 * 示例记录 Controller。
 *
 * 这是“从 Model 到接口”的教学模块，不是正式业务接口。
 * Controller 只负责：
 * - 声明路由和 HTTP 方法；
 * - 通过 Zod Schema 校验路径、查询参数和请求体；
 * - 调用 Service；
 * - 返回业务数据，由 ResponseInterceptor 自动包装统一响应。
 *
 * Controller 中不写 SQL、不拼错误响应，也不放业务规则。
 */
@ApiTags('demo')
// 教学 demo 不属于正式业务接口，保持公开方便学习调试。
@Public()
@Controller('demo/notes')
export class DemoNoteController {
  constructor(private readonly demoNoteService: DemoNoteService) {}

  /** 创建示例记录，POST 接口默认返回 HTTP 201。 */
  @Post()
  @ApiOperation({ summary: '创建示例记录' })
  @ApiCreatedResponse({
    description: '创建成功',
    ...successExample(demoNoteExample),
  })
  create(
    @Body({ schema: createDemoNoteSchema })
    input: CreateDemoNoteInput,
  ) {
    return this.demoNoteService.create(input);
  }

  /** 分页查询示例记录，返回 { total, list }。 */
  @Get()
  @ApiOperation({ summary: '分页查询示例记录' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'size', required: false, example: 20 })
  @ApiQuery({ name: 'isPublished', required: false, example: 'true' })
  @ApiOkResponse({
    description: '查询成功',
    ...successExample({
      total: 1,
      list: [demoNoteExample],
    }),
  })
  list(
    @Query({ schema: listDemoNotesQuerySchema })
    query: ListDemoNotesQuery,
  ) {
    return this.demoNoteService.list(query);
  }

  /** 根据 UUID 查询单条记录。 */
  @Get(':id')
  @ApiOperation({ summary: '查询示例记录详情' })
  @ApiParam({ name: 'id', format: 'uuid', description: '示例记录 ID' })
  @ApiOkResponse({
    description: '查询成功',
    ...successExample(demoNoteExample),
  })
  getById(
    @Param({ schema: demoNoteParamsSchema })
    params: DemoNoteParams,
  ) {
    return this.demoNoteService.getById(params.id);
  }

  /** 部分更新示例记录。 */
  @Patch(':id')
  @ApiOperation({ summary: '更新示例记录' })
  @ApiParam({ name: 'id', format: 'uuid', description: '示例记录 ID' })
  @ApiOkResponse({
    description: '更新成功',
    ...successExample(demoNoteExample),
  })
  update(
    @Param({ schema: demoNoteParamsSchema })
    params: DemoNoteParams,
    @Body({ schema: updateDemoNoteSchema })
    input: UpdateDemoNoteInput,
  ) {
    return this.demoNoteService.update(params.id, input);
  }

  /** 删除示例记录；成功时 data 为 null。 */
  @Delete(':id')
  @ApiOperation({ summary: '删除示例记录' })
  @ApiParam({ name: 'id', format: 'uuid', description: '示例记录 ID' })
  @ApiOkResponse({
    description: '删除成功',
    ...successExample(null),
  })
  async remove(
    @Param({ schema: demoNoteParamsSchema })
    params: DemoNoteParams,
  ): Promise<null> {
    await this.demoNoteService.remove(params.id);
    return null;
  }
}
