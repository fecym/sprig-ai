import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  HealthCheck,
  HealthCheckService,
  type HealthCheckResult,
} from '@nestjs/terminus';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AppConfig, NodeEnvironment } from '../config/env';
import { Public } from '../auth/public.decorator';
import { DatabaseHealthIndicator } from './database.health';

/** 存活检查返回的固定结构，与现有 Python 健康接口字段保持一致。 */
interface LivenessData {
  status: 'ok';
  service: string;
  version: string;
  environment: NodeEnvironment;
}

/**
 * 系统健康检查接口。
 *
 * live：只证明 Node 进程仍在运行，不依赖数据库；
 * ready：检查数据库连接，供负载均衡和部署平台判断是否可以接收流量。
 */
@ApiTags('system')
// 健康检查必须公开，供部署平台和负载均衡探活。
@Public()
@Controller('health')
export class HealthController {
  private readonly serviceName: string;
  private readonly serviceVersion: string;
  private readonly environment: NodeEnvironment;

  constructor(
    private readonly healthCheckService: HealthCheckService,
    private readonly databaseHealth: DatabaseHealthIndicator,
    configService: ConfigService<AppConfig, true>,
  ) {
    this.serviceName = configService.getOrThrow('APP_NAME');
    this.serviceVersion = configService.getOrThrow('APP_VERSION');
    this.environment = configService.getOrThrow('NODE_ENV');
  }

  /** 进程存活检查：不访问数据库。 */
  @Get('live')
  @ApiOperation({ summary: '进程存活检查' })
  @ApiOkResponse({
    description: 'Node 进程正在运行',
    schema: {
      example: {
        code: 0,
        message: 'success',
        data: {
          status: 'ok',
          service: 'Sprig AI Node API',
          version: '0.1.0',
          environment: 'development',
        },
      },
    },
  })
  live(): LivenessData {
    return {
      status: 'ok',
      service: this.serviceName,
      version: this.serviceVersion,
      environment: this.environment,
    };
  }

  /** 就绪检查：执行 PostgreSQL SELECT 1。 */
  @Get('ready')
  @HealthCheck({ swaggerDocumentation: false })
  @ApiOperation({ summary: '服务就绪检查' })
  @ApiOkResponse({
    description: '应用与 PostgreSQL 均可用',
    schema: {
      example: {
        code: 0,
        message: 'success',
        data: {
          status: 'ok',
          info: { database: { status: 'up', responseTime: 3 } },
          error: {},
          details: { database: { status: 'up', responseTime: 3 } },
        },
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'PostgreSQL 不可用，响应仍使用统一错误结构',
    schema: {
      example: {
        code: 19001,
        message: '服务暂时不可用',
        data: null,
      },
    },
  })
  ready(): Promise<HealthCheckResult> {
    return this.healthCheckService.check([
      () => this.databaseHealth.isHealthy(),
    ]);
  }
}
